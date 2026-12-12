import type { MeasureTiming, NormalizedNote, NormalizedScore } from '../types/score.js'

export interface PlaybackTimelineOptions {
  tempoScale: number
  startMeasure?: number
  endMeasure?: number
  countIn: boolean
}

export interface ScheduledNoteEvent {
  noteId: string
  partId: string
  measureNumber: number
  soundingMidi: number
  startQuarter: number
  endQuarter: number
  startSec: number
  durationSec: number
}

export interface MetronomeClickEvent {
  timeSec: number
  quarter: number
  measureNumber: number
  beatIndex: number
  accent: boolean
  isCountIn: boolean
}

export interface CursorStop {
  quarter: number
  timeSec: number
  measureNumber: number
}

export interface PlaybackTimeline {
  startMeasure: number
  endMeasure: number
  rangeStartQuarter: number
  rangeEndQuarter: number
  countInDurationSec: number
  contentStartSec: number
  contentEndSec: number
  totalDurationSec: number
  events: ScheduledNoteEvent[]
  countInClicks: MetronomeClickEvent[]
  metronomeClicks: MetronomeClickEvent[]
  cursorStops: CursorStop[]
}

interface MeasureWindow extends MeasureTiming {
  effectiveTempoBpm: number
  startSec: number
  endSec: number
}

function buildBeatOffsetsInMeasure(
  beats: number,
  beatType: number,
  actualDurationQuarters?: number,
  grouping?: number[]
): Array<{ offsetQuarters: number; accent: boolean }> {
  const beatDurationQuarters = 4 / beatType
  const declaredQuarters = beats * beatDurationQuarters
  const targetQuarters =
    actualDurationQuarters !== undefined && actualDurationQuarters > 1e-6
      ? actualDurationQuarters
      : declaredQuarters

  // Standard bar whose note span matches declared meter
  if (Math.abs(targetQuarters - declaredQuarters) < 1e-4) {
    const result: Array<{ offsetQuarters: number; accent: boolean }> = []
    for (let b = 0; b < beats; b += 1) {
      let accent = b === 0
      // Common 7/8 asymmetric choral subdivision (2+2+3 -> accent 1, 3, 5)
      if (grouping?.length) {
        let sum = 0
        accent = b === 0 || grouping.some((n) => (sum += n) === b)
      } else if (beats === 7 && beatType === 8) {
        accent = b === 0 || b === 2 || b === 4
      } else if (beats === 6 && beatType === 8) {
        accent = b === 0 || b === 3
      }
      result.push({
        offsetQuarters: b * beatDurationQuarters,
        accent
      })
    }
    return result
  }

  // Overfilled/underfilled OMR bar: keep a steady pulse across the actual measure length
  const isWholeQuarters =
    targetQuarters >= 2 - 1e-4 && Math.abs(targetQuarters - Math.round(targetQuarters)) < 1e-4
  const stepQuarters = isWholeQuarters ? 1 : beatDurationQuarters
  const count = Math.max(1, Math.floor((targetQuarters + 1e-4) / stepQuarters))
  const result: Array<{ offsetQuarters: number; accent: boolean }> = []
  for (let b = 0; b < count; b += 1) {
    result.push({
      offsetQuarters: b * stepQuarters,
      accent: b === 0
    })
  }
  return result
}

export function buildPlaybackTimeline(
  score: NormalizedScore,
  options: PlaybackTimelineOptions
): PlaybackTimeline {
  const tempoScale = Math.max(0.25, Math.min(2.5, options.tempoScale || 1))
  const totalMeasures = score.measures.length
  if (totalMeasures === 0) {
    return {
      startMeasure: 1,
      endMeasure: 1,
      rangeStartQuarter: 0,
      rangeEndQuarter: 0,
      countInDurationSec: 0,
      contentStartSec: 0,
      contentEndSec: 0,
      totalDurationSec: 0,
      events: [],
      countInClicks: [],
      metronomeClicks: [],
      cursorStops: []
    }
  }

  const startMeasure = Math.max(1, Math.min(totalMeasures, options.startMeasure ?? 1))
  const endMeasure = Math.max(
    startMeasure,
    Math.min(totalMeasures, options.endMeasure ?? totalMeasures)
  )

  const activeMeasures = score.measures.slice(startMeasure - 1, endMeasure)
  const firstMeasure = activeMeasures[0]
  const lastMeasure = activeMeasures[activeMeasures.length - 1]
  const rangeStartQuarter = firstMeasure.startQuarter
  const rangeEndQuarter = lastMeasure.startQuarter + lastMeasure.durationQuarters

  // Count-in: 1 full bar in firstMeasure's time signature & effective tempo
  const countInClicks: MetronomeClickEvent[] = []
  let countInDurationSec = 0
  if (options.countIn) {
    const firstEffectiveBpm = firstMeasure.tempoBpm * tempoScale
    const secPerQuarter = 60 / firstEffectiveBpm
    countInDurationSec = firstMeasure.durationQuarters * secPerQuarter
    const offsets = buildBeatOffsetsInMeasure(
      firstMeasure.beats,
      firstMeasure.beatType,
      firstMeasure.durationQuarters,
      firstMeasure.grouping
    )
    for (let i = 0; i < offsets.length; i += 1) {
      countInClicks.push({
        timeSec: offsets[i].offsetQuarters * secPerQuarter,
        quarter: rangeStartQuarter - firstMeasure.durationQuarters + offsets[i].offsetQuarters,
        measureNumber: firstMeasure.measureNumber,
        beatIndex: i + 1,
        accent: offsets[i].accent,
        isCountIn: true
      })
    }
  }

  const windows: MeasureWindow[] = []
  let runningSec = countInDurationSec
  for (let i = 0; i < activeMeasures.length; i += 1) {
    const m = activeMeasures[i]
    const effectiveTempoBpm = m.tempoBpm * tempoScale
    const durationSec = m.durationQuarters * (60 / effectiveTempoBpm)
    windows.push({
      ...m,
      effectiveTempoBpm,
      startSec: runningSec,
      endSec: runningSec + durationSec
    })
    runningSec += durationSec
  }

  const contentStartSec = countInDurationSec
  const contentEndSec = runningSec

  function quarterToSec(quarter: number): number {
    if (quarter <= rangeStartQuarter + 1e-6) return contentStartSec
    if (quarter >= rangeEndQuarter - 1e-6) return contentEndSec
    for (let i = 0; i < windows.length; i += 1) {
      const w = windows[i]
      const wEndQ = w.startQuarter + w.durationQuarters
      if (quarter >= w.startQuarter - 1e-6 && quarter <= wEndQ + 1e-6) {
        return w.startSec + (quarter - w.startQuarter) * (60 / w.effectiveTempoBpm)
      }
    }
    return contentEndSec
  }

  function findMeasureAtQuarter(quarter: number): number {
    for (let i = 0; i < windows.length; i += 1) {
      const w = windows[i]
      const wEndQ = w.startQuarter + w.durationQuarters
      if (quarter >= w.startQuarter - 1e-6 && quarter < wEndQ - 1e-6) {
        return w.measureNumber
      }
    }
    return lastMeasure.measureNumber
  }

  // Metronome clicks across all active measures
  const metronomeClicks: MetronomeClickEvent[] = []
  for (let i = 0; i < windows.length; i += 1) {
    const w = windows[i]
    const offsets = buildBeatOffsetsInMeasure(
      w.beats,
      w.beatType,
      w.durationQuarters,
      w.grouping
    )
    const secPerQuarter = 60 / w.effectiveTempoBpm
    for (let b = 0; b < offsets.length; b += 1) {
      metronomeClicks.push({
        timeSec: w.startSec + offsets[b].offsetQuarters * secPerQuarter,
        quarter: w.startQuarter + offsets[b].offsetQuarters,
        measureNumber: w.measureNumber,
        beatIndex: b + 1,
        accent: offsets[b].accent,
        isCountIn: false
      })
    }
  }

  // Build note events with tie merging & collect cursor stops
  const events: ScheduledNoteEvent[] = []
  const cursorQuarterSet = new Set<number>()

  for (let p = 0; p < score.parts.length; p += 1) {
    const part = score.parts[p]
    const inRangeNotes = part.notes
      .filter(
        (n) =>
          n.startQuarter >= rangeStartQuarter - 1e-5 &&
          n.startQuarter < rangeEndQuarter - 1e-5 &&
          n.durationQuarters > 0
      )
      .slice()
      .sort((a, b) => a.startQuarter - b.startQuarter)

    // Track open tied events by `${voice}:${soundingMidi}`
    const openTies = new Map<string, ScheduledNoteEvent>()

    for (let nIdx = 0; nIdx < inRangeNotes.length; nIdx += 1) {
      const note: NormalizedNote = inRangeNotes[nIdx]
      cursorQuarterSet.add(Math.round(note.startQuarter * 10000) / 10000)

      if (note.isRest || note.soundingMidi === undefined) {
        continue
      }

      const clampedEndQuarter = Math.min(
        rangeEndQuarter,
        note.startQuarter + note.durationQuarters
      )
      const tieKey = `${note.staff}:${note.voice}:${note.soundingMidi}`
      const openEvent = openTies.get(tieKey)

      if (
        note.tieStop &&
        openEvent &&
        Math.abs(openEvent.endQuarter - note.startQuarter) < 1e-4
      ) {
        openEvent.endQuarter = clampedEndQuarter
        openEvent.durationSec = quarterToSec(clampedEndQuarter) - openEvent.startSec
        if (!note.tieStart) {
          openTies.delete(tieKey)
        }
        continue
      }

      const startSec = quarterToSec(note.startQuarter)
      const endSec = quarterToSec(clampedEndQuarter)
      const ev: ScheduledNoteEvent = {
        noteId: note.id,
        partId: note.partId,
        measureNumber: note.measureNumber,
        soundingMidi: note.soundingMidi,
        startQuarter: note.startQuarter,
        endQuarter: clampedEndQuarter,
        startSec,
        durationSec: Math.max(0.02, endSec - startSec)
      }
      events.push(ev)

      if (note.tieStart) {
        openTies.set(tieKey, ev)
      }
    }
  }

  events.sort((a, b) => a.startSec - b.startSec || a.soundingMidi - b.soundingMidi)

  // Always include beat 1 of each measure in cursorStops as well
  for (let i = 0; i < windows.length; i += 1) {
    cursorQuarterSet.add(Math.round(windows[i].startQuarter * 10000) / 10000)
  }

  const cursorStops: CursorStop[] = Array.from(cursorQuarterSet)
    .sort((a, b) => a - b)
    .map((quarter) => ({
      quarter,
      timeSec: quarterToSec(quarter),
      measureNumber: findMeasureAtQuarter(quarter)
    }))

  return {
    startMeasure,
    endMeasure,
    rangeStartQuarter,
    rangeEndQuarter,
    countInDurationSec,
    contentStartSec,
    contentEndSec,
    totalDurationSec: contentEndSec,
    events,
    countInClicks,
    metronomeClicks,
    cursorStops
  }
}
