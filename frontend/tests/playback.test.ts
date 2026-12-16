import { estimateMidi } from '../src/audio/intonation'
import { addRoom } from '../src/audio/room'
import { voices, rate, partSound } from '../src/audio/vocal'
import { practiceMix } from '../src/audio/practice-mix'
import { afterEach, expect, it, vi } from 'vitest'
import { parseMusicXml } from '@notetool/shared'
import { ChoirAudioEngine } from '../src/audio/choir-audio-engine'

const { score } = parseMusicXml(`<score-partwise>
  <part-list><score-part id="A"><part-name>Alto</part-name></score-part></part-list>
  <part id="A">
    <measure number="1"><attributes><divisions>2</divisions>
      <time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <sound tempo="120"/>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration></note>
    </measure>
    <measure number="2"><attributes><time><beats>7</beats><beat-type>8</beat-type></time></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>7</duration></note>
    </measure>
  </part></score-partwise>`)

function player() {
  vi.useFakeTimers()
  vi.stubGlobal('window', { setInterval, clearInterval })
  const start = Date.now()
  const engine = new ChoirAudioEngine()
  const notes = vi.fn()
  // Keep the real scheduler and transport, substituting only the Web Audio boundary.
  Object.assign(engine, {
    ctx: {
      get currentTime() {
        return (Date.now() - start) / 1000
      }
    },
    scheduleNoteEvent: notes,
    scheduleMetronomeClick: vi.fn()
  })
  engine.updateConfig({ endMeasure: 2 })
  engine.loadScore(score)
  return { engine, notes }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('publishes the end of count-in and bar changes while playing', async () => {
  const { engine } = player()
  const changes: string[] = []
  engine.subscribe((s) => {
    if (s.status === 'playing') changes.push(s.isCountIn ? 'count' : String(s.currentMeasure))
  })
  await engine.play(score)
  vi.advanceTimersByTime(4300)
  expect(changes).toEqual(['count', '1', '2'])
})

it('keeps the paused beat at half speed and resumes the remainder of a held note', async () => {
  const { engine, notes } = player()
  engine.updateConfig({ countInEnabled: false })
  await engine.play(score)
  vi.advanceTimersByTime(1060)
  engine.pause()
  engine.updateConfig({ tempoScale: 0.5 })
  expect(engine.getSnapshot().currentQuarter).toBeCloseTo(2)
  notes.mockClear()
  await engine.play(score)
  expect(notes).toHaveBeenCalledTimes(1)
  expect(notes.mock.calls[0][2]).toBeCloseTo(2)
})

it.each([0.75, 1])(
  'queues ten downbeats early and exactly once at speed %s',
  async (tempoScale) => {
    const { engine, notes } = player()
    engine.updateConfig({
      countInEnabled: false,
      loopEnabled: true,
      endMeasure: 1,
      tempoScale
    })
    await engine.play(score)
    const origin = Date.now()
    for (let n = 1; n <= 10; n++) {
      const next = 0.06 + (n * 2) / tempoScale
      vi.advanceTimersByTime(Math.floor((next - 0.1) * 1000) - Date.now() + origin)
      expect(notes).toHaveBeenCalledTimes(n + 1)
      expect(notes.mock.calls[n][1]).toBeCloseTo(next)
    }
  }
)

it('steps up at the audible loop boundary, once per pass and never above full speed', async () => {
  const { engine, notes } = player()
  const faster = vi.fn()
  engine.onFasterLoop = faster
  engine.updateConfig({
    countInEnabled: false,
    loopEnabled: true,
    endMeasure: 1,
    tempoScale: 0.9
  })
  await engine.play(score)
  vi.advanceTimersByTime(2180)
  expect(faster).not.toHaveBeenCalled()
  expect(notes).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(5000)
  expect(faster.mock.calls).toEqual([[0.95], [1]])
  expect(notes).toHaveBeenCalledTimes(4)
  expect(notes.mock.calls[3][1]).toBeCloseTo(0.06 + 2 / 0.9 + 2 / 0.95 + 2)
})

it.each(['pure', 'choir', 'ooh', 'classical', 'pop'] as const)(
  'renders %s PCM with the selected speed, range and audible voice',
  async (soundMode) => {
    const partId = score.parts[0].id
    const blob = practiceMix(score, {
      startMeasure: 1,
      endMeasure: 1,
      myPartId: partId,
      tempoScale: 1,
      countInEnabled: false,
      loopEnabled: false,
      metronomeEnabled: false,
      soundMode,
      partMix: { [partId]: { gain: 1, muted: false, solo: true, octaveShift: 0 } }
    })
    const data = await blob.arrayBuffer()
    expect(new TextDecoder().decode(data.slice(0, 4))).toBe('RIFF')
    expect(new DataView(data).getUint32(24, true)).toBe(22050)
    expect(new Int16Array(data, 44).some((n) => n > 20000)).toBe(true)
  }
)

it.each([0.75, 1])(
  'keeps the first attack and displayed bar across ten mixed-meter loops at %s',
  async (tempoScale) => {
    const { engine, notes } = player()
    engine.updateConfig({
      countInEnabled: false,
      loopEnabled: true,
      endMeasure: 2,
      tempoScale
    })
    await engine.play(score)
    const origin = Date.now()
    const advance = (sec: number) =>
      vi.advanceTimersByTime(origin + Math.round(sec * 1000) - Date.now())
    for (let n = 0; n < 10; n++) {
      const beat = 0.06 + (3.75 * n) / tempoScale
      advance(beat + 0.07)
      expect(engine.getSnapshot().currentMeasure).toBe(1)
      expect(notes.mock.calls[2 * n][1]).toBeCloseTo(beat)
      advance(beat + 2 / tempoScale + 0.07)
      expect(engine.getSnapshot().currentMeasure).toBe(2)
      expect(notes.mock.calls[2 * n + 1][1]).toBeCloseTo(beat + 2 / tempoScale)
    }
    expect(notes).toHaveBeenCalledTimes(20)
  }
)

it('keeps the vocal ensemble in tune and gives each section its own sound', () => {
  const alto = score.parts[0]
  for (const vowel of ['choir', 'ooh', 'classical', 'pop'] as const) {
    const [left, right] = voices(alto, 69, vowel)
    expect(left).not.toBe(right)
    expect(voices({ ...alto, id: 'other' }, 69, vowel)[0][100]).not.toEqual(left[100])
    let best = 0,
      peak = 0
    for (let hz = 410; hz <= 470; hz++) {
      let x = 0,
        y = 0
      for (let i = 0; i < left.length; i++) {
        const angle = (i * hz * 2 * Math.PI) / rate
        x += left[i] * Math.cos(angle)
        y += left[i] * Math.sin(angle)
      }
      const power = x * x + y * y
      if (power > peak) {
        peak = power
        best = hz
      }
    }
    expect(Math.abs(best - 440)).toBeLessThan(6)
  }
  expect(partSound('focus-piano', true)).toBe('piano')
  expect(partSound('focus-piano', false)).toBe('choir')
})

it('checks solo pitches and rejects silence', () => {
  const frame = new Float32Array(4096)
  expect(estimateMidi(frame, 48000)).toBeNull()
  for (const hz of [82.41, 220, 440, 523.25, 880]) {
    for (let i = 0; i < frame.length; i++) {
      const angle = (i * hz * 2 * Math.PI) / 48000
      frame[i] = 0.6 * Math.sin(angle) + 0.35 * Math.sin(2 * angle)
    }
    expect(estimateMidi(frame, 48000)).toBeCloseTo(69 + 12 * Math.log2(hz / 440), 1)
  }
})
it('keeps dry attacks and lets cathedral reflections outlast the rehearsal room', () => {
  function tail(room: 'church' | 'studio' | 'hall' | 'dry') {
    const signal = new Float32Array(2 * rate)
    signal[0] = 1
    addRoom(signal, rate, room)
    expect(signal[0]).toBe(1)
    return signal.slice(rate).reduce((s, x) => s + x * x, 0)
  }
  expect(tail('dry')).toBe(0)
  expect(tail('hall')).toBeGreaterThan(tail('studio'))
  expect(tail('hall')).toBeLessThan(tail('church'))
  expect(tail('church')).toBeGreaterThan(tail('studio') + 0.00001)
})
