import type { SoundMode } from '../audio/audio-provider'
import { singingLanguage } from '../audio/syllables'
import { Pronunciation } from './Pronunciation'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { NormalizedPart, NormalizedScore } from '@notetool/shared'
import type { AudioProvider, PlaybackSnapshot } from '../audio/audio-provider'

export function Lyrics({
  selected,
  onVerse,
  soundMode,
  onSoundModeChange,
  part,
  score,
  engine,
  snapshot,
  start,
  end,
  onSeek
}: {
  selected: string
  onVerse: (verse: string) => void
  soundMode: SoundMode
  onSoundModeChange: (sound: SoundMode) => void
  part: NormalizedPart
  score: NormalizedScore
  engine: AudioProvider
  snapshot: PlaybackSnapshot
  start: number
  end: number
  onSeek: (bar: number) => void
}) {
  const active = useRef<HTMLButtonElement>(null)
  const [syllable, setSyllable] = useState('')
  const verses = useMemo(
    () => Array.from(new Set(part.notes.flatMap((n) => n.verses?.map((v) => v.number) ?? []))),
    [part]
  )
  const lang = singingLanguage(soundMode)
  const verse = verses.includes(selected) ? selected : verses[0]
  const groups = useMemo(
    () =>
      score.measures.slice(start - 1, end).map((bar) => ({
        bar,
        notes: part.notes
          .filter((n) => n.measureNumber === bar.measureNumber)
          .flatMap((n) => {
            if (!n.verses) return n.lyric ? [n] : []
            const word = n.verses.find((v) => v.number === verse)
            return word ? [{ ...n, lyric: word.text, lyricSyllabic: word.syllabic }] : []
          })
      })),
    [part, score, start, end, verse]
  )
  const current = groups.find((g) => g.bar.measureNumber === snapshot.currentMeasure)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    let frame: number
    function tick() {
      const snap = engine.getSnapshot()
      const note = current?.notes.find(
        (n) =>
          n.startQuarter <= snap.currentQuarter &&
          n.startQuarter + n.durationQuarters > snap.currentQuarter
      )
      setSyllable(snap.isCountIn ? '' : (note?.id ?? ''))
      if (snap.status === 'playing') frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [engine, current, snapshot])
  // Read whole words even if a syllable crosses a bar line.
  const words = useMemo(() => {
    const lines = groups.flatMap((g) => g.notes)
    const start = lines.findIndex((n) => n.measureNumber === snapshot.currentMeasure)
    if (start < 0) return ''
    let first = start,
      last = start + (current?.notes.length ?? 1) - 1
    while (first > 0 && ['middle', 'end'].includes(lines[first].lyricSyllabic ?? '')) first--
    while (
      last + 1 < lines.length &&
      ['begin', 'middle'].includes(lines[last].lyricSyllabic ?? '')
    )
      last++
    return lines
      .slice(first, last + 1)
      .map(
        (n) =>
          (n.lyric ?? '') + (['begin', 'middle'].includes(n.lyricSyllabic ?? '') ? '' : ' ')
      )
      .join('')
      .trim()
  }, [groups, current, snapshot.currentMeasure])
  return (
    <div className="flex-1 overflow-y-auto bg-paper">
      <div className="sticky top-0 z-10">
        <Pronunciation
          lang={lang}
          onSoundModeChange={onSoundModeChange}
          text={words}
          bar={snapshot.currentMeasure}
          playing={snapshot.status === 'playing'}
        />
        {verses.length > 1 && (
          <label className="sticky top-0 block bg-white p-2 text-center">
            Verse{' '}
            <select className="p-2" value={verse} onChange={(e) => onVerse(e.target.value)}>
              {verses.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="mx-auto max-w-3xl px-4 py-[15vh]">
        {groups.map(({ bar, notes }) => {
          const here = bar.measureNumber === snapshot.currentMeasure
          return (
            <button
              key={bar.measureNumber}
              ref={here ? active : undefined}
              onClick={() => onSeek(bar.measureNumber)}
              aria-current={here ? 'step' : undefined}
              className={`w-full flex items-baseline gap-5 p-4 text-left border-b border-border ${here ? 'bg-white text-brand-700' : 'text-muted'}`}
            >
              <span className="text-sm font-bold tabular-nums">
                {bar.rehearsal} {bar.printed ?? bar.measureNumber}
              </span>
              <span className="text-3xl sm:text-4xl leading-relaxed font-serif">
                {notes.length ? (
                  notes.map((n) => (
                    <span
                      key={n.id}
                      className={syllable === n.id ? 'bg-amber-200 text-ink rounded-md' : ''}
                    >
                      {n.lyric}
                      {['begin', 'middle'].includes(n.lyricSyllabic ?? '') ? '' : ' '}
                    </span>
                  ))
                ) : (
                  <span className="italic text-xl">
                    {part.notes.some((n) => n.measureNumber === bar.measureNumber && !n.isRest)
                      ? 'No words marked'
                      : (() => {
                          const next = part.notes.find(
                            (n) =>
                              !n.isRest &&
                              n.measureNumber > bar.measureNumber &&
                              n.measureNumber <= end
                          )
                          return next
                            ? 'Rest · ' +
                                (next.measureNumber - bar.measureNumber) +
                                ' bar(s) until ' +
                                (score.measures[next.measureNumber - 1].printed ??
                                  next.measureNumber)
                            : 'Rest to the end'
                        })()}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
