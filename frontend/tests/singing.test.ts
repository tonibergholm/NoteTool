import { backingLines, sungSection } from '../src/audio/section'
import { buildPlaybackTimeline } from '@notetool/shared'
import { guideNote } from '../src/audio/guide'
import type { PlaybackConfig } from '../src/audio/audio-provider'
import { describe, expect, it } from 'vitest'
import { parseMusicXml, lyricLanguages, type LyricLanguage } from '@notetool/shared'
import { phones, syllables, singingLanguage } from '../src/audio/syllables'
import { sing } from '../src/audio/singing'
import { estimateMidi } from '../src/audio/intonation'
import { rate } from '../src/audio/vocal'
import { practiceMix } from '../src/audio/practice-mix'

const { score } = parseMusicXml(`<score-partwise>
<part-list><score-part id="P"><part-name>Alto</part-name></score-part></part-list>
<part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><lyric number="1"><text>Sing</text></lyric><lyric number="2"><text>Ring</text></lyric></note>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration></note>
<note><rest/><duration>1</duration></note>
<note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration></note>
</measure></part></score-partwise>`)

describe('Sung guide', () => {
  it('moves closing sounds to the last pitch and clears the vowel after a rest', () => {
    expect([...syllables(score, 'eng').values()]).toEqual(['sI', 'IN', 'A'])
    expect([...syllables(score, 'eng', '2').values()]).toEqual(['rI', 'IN', 'A'])
    expect([...syllables(score, 'eng', '99').values()]).toEqual(['sI', 'IN', 'A'])
  })
  it('uses a held vowel on a tied continuation without doubling the attack', () => {
    const tied = structuredClone(score)
    const [first, second] = tied.parts[0].notes
    first.tieStart = true
    second.tieStop = true
    second.soundingMidi = first.soundingMidi
    const words = syllables(tied, 'eng')
    expect(words.get(first.id)).toBe('sIN')
    expect(words.get(second.id)).toBe('IN')
  })
  it('keeps consonants inside the note and tunes the vowel', () => {
    for (const pitch of [43, 55, 64, 69, 76]) {
      const pcm = sing('sIN', pitch, 0.8, 'Alto 2')
      expect(pcm.length).toBe(Math.round(0.8 * rate))
      expect(pcm[0] === 0 && pcm[pcm.length - 1] === 0).toBe(true)
      expect(estimateMidi(pcm.slice(4200, 8296), rate)).toBeCloseTo(pitch, 0)
    }
    expect(sing('strENgTs', 60, 0.02, 'Bass').every(Number.isFinite)).toBe(true)
  })
  it('makes language-specific sounds for all supported languages', () => {
    const examples = {
      eng: 'shine',
      fin: 'yö',
      swe: 'sjö',
      deu: 'schön',
      fra: 'jour',
      ita: 'ciao',
      spa: 'niño'
    }
    const result = []
    for (const lang of Object.keys(lyricLanguages) as LyricLanguage[]) {
      expect(singingLanguage(`sing-${lang}`)).toBe(lang)
      const sounds = phones(examples[lang], lang)
      result.push(sounds)
      const pcm = sing(sounds, 60, 0.2, 'Tenor')
      expect(pcm.every(Number.isFinite) && pcm.some((v) => Math.abs(v) > 0.04)).toBe(true)
    }
    expect(new Set(result).size).toBe(7)
  })
  it('exports selected words at the same tempo with different verses', async () => {
    const render = (verse: string) =>
      practiceMix(score, {
        startMeasure: 1,
        endMeasure: 1,
        tempoScale: 0.8,
        partMix: { P: { gain: 1, muted: false, solo: false, octaveShift: 0 } },
        loopEnabled: false,
        countInEnabled: false,
        metronomeEnabled: false,
        myPartId: 'P',
        soundMode: 'sing-eng',
        verse
      }).arrayBuffer()
    const [a, b] = await Promise.all([render('1'), render('2')])
    expect(a.byteLength).toBe(b.byteLength)
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false)
  })
})

it('retimes prepared audio without transposing and falls back when the line changes', () => {
  const config: PlaybackConfig = {
    myPartId: 'P',
    partMix: { P: { gain: 1, muted: false, solo: false, octaveShift: 0 } },
    loopEnabled: false,
    countInEnabled: false,
    metronomeEnabled: false,
    tempoScale: 1,
    startMeasure: 1,
    endMeasure: 1,
    soundMode: 'sing-eng'
  }
  const samples = Int8Array.from({ length: rate }, (_, i) =>
    Math.round(98 * Math.sin((440 * 2 * Math.PI * i) / rate))
  )
  const prepared = {
    ...score,
    guide: {
      hash: 'test',
      tempoScale: 0.75,
      clips: { test: Buffer.from(samples).toString('base64') }
    }
  }
  for (const duration of [0.4, 0.75, 1, 1.5]) {
    const pcm = guideNote(prepared, config, 'P', 'test', duration)!
    expect(pcm.length).toBe(Math.round(rate * duration))
    expect(estimateMidi(pcm.slice(800, 4896), rate)).toBeCloseTo(69, 0)
    expect(guideNote(prepared, config, 'P', 'test', duration, 0.2)?.length).toBe(4410)
  }
  expect(guideNote(prepared, { ...config, verse: '2' }, 'P', 'test', 1)).toBeUndefined()
  expect(
    guideNote(prepared, { ...config, soundMode: 'sing-fin' }, 'P', 'test', 1)
  ).toBeUndefined()
  config.partMix.P.octaveShift = 1
  expect(guideNote(prepared, config, 'P', 'test', 1)).toBeUndefined()
})

it('keeps stereo section timing, tuning and attacks consistent when resuming', () => {
  const event = buildPlaybackTimeline(score, { countIn: false, tempoScale: 1 }).events[0]
  const config: PlaybackConfig = {
    startMeasure: 1,
    endMeasure: 1,
    myPartId: null,
    tempoScale: 1,
    countInEnabled: false,
    loopEnabled: false,
    metronomeEnabled: false,
    soundMode: 'sing-eng',
    partMix: { P: { gain: 1, muted: false, solo: false, octaveShift: 0 } }
  }
  const tone = Int8Array.from({ length: Math.round(event.durationSec * rate) }, (_, i) =>
    Math.round(92 * Math.sin((440 * 2 * Math.PI * i) / rate))
  )
  const guide = {
    hash: 'test',
    tempoScale: 1,
    clips: {
      [event.noteId]: Buffer.from(tone).toString('base64')
    }
  }
  for (const piece of [score, { ...score, guide }]) {
    const channels = sungSection(piece, config, event, 'A', 69)
    const resumed = sungSection(piece, config, event, 'A', 69, undefined, 0.1)
    expect(channels[0].some((x, i) => x !== channels[1][i])).toBe(true)
    channels.forEach((pcm, i) => {
      expect(pcm.length).toBe(tone.length)
      expect(pcm.every(Number.isFinite)).toBe(true)
      expect(pcm[0] === 0 && pcm[pcm.length - 1] === 0).toBe(true)
      expect(estimateMidi(pcm.slice(2000, 6096), rate)).toBeCloseTo(69, 0)
      expect(resumed[i]).toEqual(pcm.slice(-2205))
    })
  }
})

it('only softens repeated backing syllables under an audible, separate lyric line', () => {
  const note = buildPlaybackTimeline(score, { countIn: false, tempoScale: 1 }).events[0]
  const words = new Map([
    ['a', 'JIN'],
    ['b', '@'],
    ['c', 'dA'],
    ['d', 'JIN'],
    ['e', 'bElz']
  ])
  const events = [...words.keys()].map((noteId) => ({
    ...note,
    noteId,
    partId: noteId === 'e' ? 'lead' : 'P'
  }))
  const lines = backingLines(events, words)
  expect(lines.get('a')).toEqual(['lead'])
  expect(lines.has('e')).toBe(false)
  expect(backingLines(events.slice(0, 4), words).size).toBe(0)
  const mix = { gain: 1, muted: false, solo: false, octaveShift: 0 } as const
  const render = (mine: string | null, muted: boolean, solo: boolean) =>
    sungSection(
      score,
      {
        startMeasure: 1,
        endMeasure: 1,
        myPartId: mine,
        tempoScale: 1,
        countInEnabled: false,
        loopEnabled: false,
        metronomeEnabled: false,
        soundMode: 'sing-eng',
        partMix: { P: { ...mix, solo }, lead: { ...mix, muted } }
      },
      events[0],
      'JIN',
      69,
      lines.get('a')
    )[0].reduce((sum, x) => sum + x * x, 0)
  const full = render('P', false, false)
  expect(render(null, false, false)).toBeLessThan(full / 2)
  expect(render(null, true, false)).toBe(full)
  expect(render(null, false, true)).toBe(full)
})
