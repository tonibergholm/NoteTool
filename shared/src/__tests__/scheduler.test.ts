import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { buildPlaybackTimeline, parseMusicXml } from '../index.js'

const jingleXml = fs.readFileSync(
  path.resolve(process.cwd(), '../samples/jingle-bells-excerpt.musicxml'),
  'utf8'
)

describe('buildPlaybackTimeline', () => {
  it('merges tied notes across barline 2->3 while keeping cursor stop at measure 3', () => {
    const { score } = parseMusicXml(jingleXml)
    const timeline = buildPlaybackTimeline(score, {
      tempoScale: 1,
      countIn: false
    })

    // 15.5 quarter beats at 144 BPM = 15.5 * (60 / 144) = 6.458333... s
    expect(timeline.contentStartSec).toBe(0)
    expect(timeline.contentEndSec).toBeCloseTo(15.5 * (60 / 144), 5)

    // P1 measure 2 note 4 (D5, 1q at q=7) ties to measure 3 note 1 (D5, 0.5q at q=8)
    const p1Events = timeline.events.filter((e) => e.partId === 'P1')
    const tiedEvent = p1Events.find((e) => Math.abs(e.startQuarter - 7) < 1e-4)
    expect(tiedEvent).toBeDefined()
    expect(tiedEvent!.endQuarter).toBeCloseTo(8.5, 5)
    expect(tiedEvent!.durationSec).toBeCloseTo(1.5 * (60 / 144), 5)

    // No separate attack event at q=8 for P1
    const duplicateAttack = p1Events.find((e) => Math.abs(e.startQuarter - 8) < 1e-4)
    expect(duplicateAttack).toBeUndefined()

    // Cursor stops still visit q=8 (start of Measure 3)
    expect(timeline.cursorStops.some((c) => Math.abs(c.quarter - 8) < 1e-4)).toBe(true)

    // Metronome clicks follow meter changes: 4 + 4 + 7 + 4 = 19 clicks
    expect(timeline.metronomeClicks).toHaveLength(19)
    const m3Clicks = timeline.metronomeClicks.filter((c) => c.measureNumber === 3)
    expect(m3Clicks).toHaveLength(7)
    expect(m3Clicks[0].accent).toBe(true)
    expect(m3Clicks[2].accent).toBe(true)
    expect(m3Clicks[4].accent).toBe(true)
  })

  it('adds count-in clicks and supports A-B measure range + tempo scaling', () => {
    const { score } = parseMusicXml(jingleXml)
    const timeline = buildPlaybackTimeline(score, {
      tempoScale: 0.5, // effective 72 BPM
      startMeasure: 3,
      endMeasure: 4,
      countIn: true
    })

    // Measure 3 is 7/8 = 3.5 quarters; at 72 BPM -> 3.5 * (60 / 72) = 2.91667s count-in
    expect(timeline.countInClicks).toHaveLength(7)
    expect(timeline.countInDurationSec).toBeCloseTo(3.5 * (60 / 72), 5)
    expect(timeline.contentStartSec).toBeCloseTo(timeline.countInDurationSec, 5)
    // Measures 3 + 4 = 7.5 quarters at 72 BPM
    expect(timeline.contentEndSec - timeline.contentStartSec).toBeCloseTo(
      7.5 * (60 / 72),
      5
    )
  })
})
