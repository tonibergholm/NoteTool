import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { parseMusicXml, reviewBars, buildPlaybackTimeline } from '@notetool/shared'
import { ChoirAudioEngine } from '../src/audio/choir-audio-engine'

const input = process.env.CHOIR_TEST_SCORE
// Optional local exercise for a reviewed MusicXML file. No score goes into CI.
it.skipIf(!input)(
  'rehearses the chosen bars with every entrance scheduled once per pass',
  async () => {
    const { score } = parseMusicXml(readFileSync(input!, 'utf8'))
    const startMeasure = Number(process.env.CHOIR_TEST_FROM || 1)
    const endMeasure = Number(process.env.CHOIR_TEST_THROUGH || score.measures.length)
    expect(reviewBars(score)).toHaveLength(0)
    expect(startMeasure).toBeGreaterThanOrEqual(1)
    expect(endMeasure).toBeLessThanOrEqual(score.measures.length)
    expect(endMeasure).toBeGreaterThanOrEqual(startMeasure)
    vi.useFakeTimers()
    vi.stubGlobal('window', { setInterval, clearInterval })
    try {
      for (const tempoScale of [0.75, 1]) {
        const options = { tempoScale, startMeasure, endMeasure }
        const timeline = buildPlaybackTimeline(score, { ...options, countIn: false })
        const start = Date.now()
        const engine = new ChoirAudioEngine()
        const notes = vi.fn()
        Object.assign(engine, {
          ctx: {
            get currentTime() {
              return (Date.now() - start) / 1000
            }
          },
          scheduleNoteEvent: notes,
          scheduleMetronomeClick: vi.fn()
        })
        engine.updateConfig({ ...options, countInEnabled: false, loopEnabled: true })
        engine.loadScore(score)
        await engine.play(score)
        const duration = timeline.contentEndSec
        expect(timeline.events.length).toBeGreaterThan(0)
        for (let pass = 0; pass < 10; pass++) {
          const anchor = 0.06 + duration * pass
          for (const measure of score.measures.slice(startMeasure - 1, endMeasure)) {
            const click = timeline.metronomeClicks.find(
              (e) => e.measureNumber === measure.measureNumber
            )
            expect(click).toBeDefined()
            const target = start + Math.round(1000 * (anchor + click!.timeSec + 0.07))
            vi.advanceTimersByTime(target - Date.now())
            expect(engine.getSnapshot().currentMeasure).toBe(measure.measureNumber)
          }
          vi.advanceTimersByTime(start + Math.round((anchor + duration) * 1000) - Date.now())
          const passNotes = notes.mock.calls.filter(
            (call) => call[1] >= anchor - 0.001 && call[1] < anchor + duration - 0.001
          )
          expect(passNotes).toHaveLength(timeline.events.length)
          timeline.events.forEach((event, i) => {
            expect(passNotes[i][0].partId).toBe(event.partId)
            expect(passNotes[i][0].soundingMidi).toBe(event.soundingMidi)
            expect(passNotes[i][1]).toBeCloseTo(anchor + event.startSec, 3)
          })
        }
        engine.stop()
      }
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  },
  30000
)
