import { useEffect, useState, useRef } from 'react'
import {
  extractMusicXmlFromBuffer,
  parseMusicXml,
  type NormalizedScore,
  type NewEditPatch
} from '@notetool/shared'
import type { BarReview, ScoreResultPayload } from '@notetool/shared'
import { AlertTriangle, Download, FileCode, X } from 'lucide-react'

function BarPreview({ bar, score }: { bar: number; score: NormalizedScore }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = host.current!
    root.replaceChildren()
    const render = () => {
      const nodes = document.querySelectorAll<SVGGElement>(
        '.osmd-score-container [data-measure-number="' + bar + '"]'
      )
      for (const m of nodes) {
        const box = m.getBBox()
        if (!box.width || !box.height) continue
        const title = document.createElement('small')
        title.textContent = score.parts.find((p) => p.id === m.dataset.partId)?.name ?? ''
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        svg.setAttribute(
          'viewBox',
          [box.x - 5, box.y - 5, box.width + 10, box.height + 10].join(' ')
        )
        svg.setAttribute('class', 'max-h-36 w-full')
        const copy = m.cloneNode(true) as SVGGElement
        copy.removeAttribute('transform')
        copy.removeAttribute('id')
        copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
        svg.append(copy)
        root.append(title, svg)
      }
    }
    const timer = setTimeout(render, 300)
    return () => clearTimeout(timer)
  }, [bar, score])
  return <div ref={host} className="max-h-60 overflow-auto bg-white rounded-xl" />
}

interface DiagnosticsDrawerProps {
  apply: (patch: NewEditPatch) => Promise<void>
  undo: () => void
  redo?: () => void
  editable: boolean
  error: string | null
  busy: boolean
  reviews: BarReview[]
  onPlayFromBar: (bar: number) => void
  isOpen: boolean
  payload: ScoreResultPayload | null
  onClose: () => void
  onExportMusicXml: () => void
}

function formatSpan(value: number) {
  return Number(value.toFixed(2))
}

export function DiagnosticsDrawer({
  apply,
  undo,
  redo,
  editable,
  error,
  busy,
  reviews,
  onPlayFromBar,
  isOpen,
  payload,
  onClose,
  onExportMusicXml
}: DiagnosticsDrawerProps) {
  const [bar, setBar] = useState(1)
  const [meter, setMeter] = useState('')
  const [comparison, setComparison] = useState('')
  const [original, setOriginal] = useState('')
  const [isPdf, setPdf] = useState(false)
  const [magnify, setMagnify] = useState(160)
  useEffect(
    () => () => {
      if (original) URL.revokeObjectURL(original)
    },
    [original]
  )
  useEffect(() => {
    setBar(reviews[0]?.measure.measureNumber ?? 1)
    setOriginal('')
    setComparison('')
    setMeter('')
  }, [payload?.job.jobId])
  if (!isOpen || !payload) return null

  const { job, score } = payload
  const { diagnostics, stats } = {
    diagnostics: job.diagnostics,
    stats: score.stats
  }

  const current = score.measures[bar - 1] ?? score.measures[0]
  async function compare(file: File) {
    try {
      const xml = await extractMusicXmlFromBuffer(
        new Uint8Array(await file.arrayBuffer()),
        file.name
      )
      const other = parseMusicXml(xml).score
      function signature(s: NormalizedScore) {
        const bars = s.measures.map((m) => [
          m.beats + '/' + m.beatType,
          JSON.stringify(m.grouping)
        ])
        s.parts.forEach((p, i) =>
          p.notes.forEach((n) =>
            bars[n.measureNumber - 1]?.push(
              [
                i,
                n.staff,
                n.voice,
                n.startQuarter - s.measures[n.measureNumber - 1].startQuarter,
                n.durationQuarters,
                n.soundingMidi,
                n.lyric,
                JSON.stringify(n.verses),
                n.tieStart,
                n.tieStop
              ].join('|')
            )
          )
        )
        return bars.map((b) => JSON.stringify(b))
      }
      const a = signature(score),
        b = signature(other)
      const changed = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i).filter(
        (i) => a[i] !== b[i]
      )
      setComparison(
        other.parts.length +
          ' parts, ' +
          b.length +
          ' bars. ' +
          (changed.length
            ? 'Changed bars by part order · ' + changed.map((i) => i + 1).join(', ')
            : 'No note, word or meter changes detected.') +
          ' Use Add song to import the corrected copy.'
      )
    } catch (e) {
      setComparison((e as Error).message)
    }
  }

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(score, null, 2)], {
      type: 'application/json'
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${job.fileName.replace(/\.[^.]+$/, '')}-normalized.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
      <div className="w-full max-w-lg bg-surface h-full shadow-2xl border-l border-border flex flex-col">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="font-bold text-lg text-ink">Score Diagnostics</h2>
            <p className="text-xs text-muted">{job.fileName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close diagnostics"
            className="h-11 w-11 rounded-lg hover:bg-paper inline-flex items-center justify-center text-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Summary metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-border bg-paper p-3">
              <div className="text-[11px] text-muted uppercase">Parts</div>
              <div className="text-xl font-bold text-ink">{stats.partCount}</div>
            </div>
            <div className="rounded-xl border border-border bg-paper p-3">
              <div className="text-[11px] text-muted uppercase">Measures</div>
              <div className="text-xl font-bold text-ink">{stats.measureCount}</div>
            </div>
            <div className="rounded-xl border border-border bg-paper p-3">
              <div className="text-[11px] text-muted uppercase">Notes</div>
              <div className="text-xl font-bold text-ink">{stats.noteCount}</div>
            </div>
            <div className="rounded-xl border border-border bg-paper p-3">
              <div className="text-[11px] text-muted uppercase">Lyrics</div>
              <div className="text-xl font-bold text-ink">{stats.lyricCount}</div>
            </div>
          </div>

          {editable && current && (
            <section className="space-y-3 text-sm">
              <details>
                <summary className="cursor-pointer py-2 font-semibold">
                  Parts and first pitches
                </summary>
                {score.parts.map((p) => {
                  const first = p.notes.find((n) => n.pitch)
                  return (
                    <p key={p.id} className="py-2 border-b border-border">
                      {p.name} · {p.defaultClef} ·{' '}
                      {first?.pitch
                        ? first.pitch.step +
                          (({ 1: '♯', '-1': '♭' } as Record<number, string>)[
                            first.pitch.alter
                          ] ?? '') +
                          ' ' +
                          first.pitch.octave
                        : 'Rest'}{' '}
                      {new Set(p.notes.map((n) => n.voice)).size > 1
                        ? ' · Shared voices play together'
                        : ''}
                    </p>
                  )
                })}
              </details>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  Review bar
                  <select
                    className="field"
                    value={bar}
                    onChange={(e) => {
                      setBar(+e.target.value)
                      setMeter('')
                    }}
                  >
                    {score.measures.map((m) => (
                      <option key={m.measureNumber} value={m.measureNumber}>
                        {m.printed ?? m.measureNumber} · {m.beats}/{m.beatType}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Meter or grouping
                  <input
                    className="field"
                    value={meter}
                    placeholder={
                      (current.grouping?.join('+') || current.beats) + '/' + current.beatType
                    }
                    onChange={(e) => setMeter(e.target.value)}
                  />
                </label>
              </div>
              <p>
                Enter 4/4 or 3+2+2/8. This applies to every part until the next written meter.
                Durations stay unchanged.
              </p>
              <div className="flex items-center gap-4 text-brand-700 font-semibold">
                <button
                  className="py-3 disabled:opacity-40"
                  disabled={busy || !/^\d+(\+\d+)*\/\d+$/.test(meter)}
                  onClick={() => {
                    const [g, d] = meter.split('/')
                    void apply({
                      type: 'set_meter',
                      groups: g.split('+').map(Number),
                      denominator: +d,
                      bar
                    })
                  }}
                >
                  Apply meter
                </button>
                <button
                  className="py-3 disabled:opacity-40"
                  disabled={busy || !payload.patches.length}
                  onClick={undo}
                >
                  Undo
                </button>
                <button
                  className="py-3 disabled:opacity-40"
                  disabled={busy || !redo}
                  onClick={redo}
                >
                  Redo
                </button>
                <button onClick={() => onPlayFromBar(Math.max(1, bar - 1))}>
                  Play lead-in
                </button>
              </div>
              {error && (
                <p role="alert" className="text-red-700">
                  {error}
                </p>
              )}
              <details>
                <summary className="cursor-pointer font-semibold py-2">
                  Compare original or MuseScore revision
                </summary>
                <label className="block my-3">
                  Original PDF or reference image, kept in this browser
                  <input
                    className="block max-w-full"
                    type="file"
                    accept=".pdf,image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) {
                        const pdf = f.type === 'application/pdf'
                        setPdf(pdf)
                        setOriginal(URL.createObjectURL(f))
                      }
                    }}
                  />
                </label>
                {original &&
                  (isPdf ? (
                    <iframe title="Score reference" className="w-full h-72" src={original} />
                  ) : (
                    <>
                      <label>
                        Reference zoom
                        <input
                          type="range"
                          min="100"
                          max="600"
                          value={magnify}
                          onChange={(e) => setMagnify(+e.target.value)}
                        />
                      </label>
                      <div className="h-52 overflow-auto">
                        <img
                          alt="Original score"
                          style={{ width: magnify + '%', maxWidth: 'none' }}
                          src={original}
                        />
                      </div>
                    </>
                  ))}
                <p>Rendered bar {current.printed ?? bar}</p>
                <BarPreview bar={bar} score={score} />
                <p className="mb-2">
                  For missing notes or rests, export MusicXML below, repair it in MuseScore,
                  then select that file here to compare before importing.
                </p>
                <input
                  type="file"
                  accept=".musicxml,.xml,.mxl"
                  aria-label="Compare corrected score"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void compare(f)
                  }}
                />
                <p>{comparison}</p>
              </details>
            </section>
          )}
          {reviews.length > 0 && (
            <section className="space-y-2">
              <h3 className="font-bold text-amber-900">
                Review pitch and timing in {reviews.length}{' '}
                {reviews.length === 1 ? 'bar' : 'bars'}
              </h3>
              <p className="text-sm text-muted">
                Compare these bars with the original. Pickups and irregular bars can be
                intentional. Playing outside your current range resets the range and loop.
              </p>
              <div className="flex flex-wrap gap-3 text-xs">
                {[
                  'Check octave or clef',
                  'Missing staff',
                  'Different lengths',
                  'Check meter or pickup'
                ].map((reason) => {
                  const group = reviews.filter((r) =>
                    reason === 'Check octave or clef'
                      ? r.pitchWarnings.length > 0
                      : (r.spans.every((s) => Math.abs(s.quarters - r.expected) <= 0.01) &&
                        Math.abs(r.measure.durationQuarters - r.expected) <= 0.01
                          ? null
                          : r.spans.some((s) => !s.quarters)
                            ? 'Missing staff'
                            : new Set(r.spans.map((s) => formatSpan(s.quarters))).size > 1
                              ? 'Different lengths'
                              : 'Check meter or pickup') === reason
                  )
                  return group.length ? (
                    <button
                      key={reason}
                      className="py-2 text-brand-700 font-semibold"
                      onClick={() => {
                        setBar(group[0].measure.measureNumber)
                        setMeter('')
                      }}
                    >
                      {reason} · {group.length}
                    </button>
                  ) : null
                })}
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-amber-200 rounded-xl border border-amber-200 bg-amber-50">
                {reviews.map(({ measure, expected, spans, pitchWarnings }) => {
                  const groups = new Map<number, string[]>()
                  for (const span of spans) {
                    const length = formatSpan(span.quarters)
                    const names = groups.get(length) ?? []
                    names.push(span.part)
                    groups.set(length, names)
                  }
                  return (
                    <div className="p-3 text-sm text-amber-950" key={measure.measureNumber}>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          className="font-bold underline"
                          onClick={() => {
                            setBar(measure.measureNumber)
                            setMeter('')
                          }}
                        >
                          Bar {measure.printed ?? measure.measureNumber} · {measure.beats}/
                          {measure.beatType}
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayFromBar(measure.measureNumber)}
                          aria-label={`Play from bar ${measure.measureNumber}`}
                          className="min-h-[44px] px-3 rounded-lg bg-brand-600 text-white font-semibold"
                        >
                          Play from here
                        </button>
                      </div>
                      {pitchWarnings.length > 0 && (
                        <div className="mb-2">
                          <p className="font-semibold">
                            Check octave, clef and voice assignment
                          </p>
                          {pitchWarnings.map((warning, index) => (
                            <p key={index}>{warning}</p>
                          ))}
                        </div>
                      )}
                      <p>
                        Expected {formatSpan(expected)} quarter beats · Playback{' '}
                        {formatSpan(measure.durationQuarters)}
                      </p>
                      {[...groups].map(([length, names]) => (
                        <p key={length} className="text-xs mt-1">
                          {names.join(', ')} — {length} quarter beats
                        </p>
                      ))}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* Engine details */}
          <div className="rounded-xl border border-border bg-paper/60 p-3.5 text-xs space-y-1.5">
            <div>
              <strong>Engine:</strong> {diagnostics.engine}
            </div>
            <div>
              <strong>Highlighter filter:</strong>{' '}
              {diagnostics.removeHighlighter ? 'Enabled (red-channel 300 DPI)' : 'Off'}
            </div>
            {diagnostics.pageCount !== undefined && (
              <div>
                <strong>Pages:</strong> {diagnostics.processedPages ?? 'all'} of{' '}
                {diagnostics.pageCount}
              </div>
            )}
            {diagnostics.durationMs !== undefined && (
              <div>
                <strong>Extraction time:</strong> {(diagnostics.durationMs / 1000).toFixed(1)}s
              </div>
            )}
            <div>
              <strong>Manual edits applied:</strong> {payload.patches.length}
            </div>
          </div>

          {/* Warnings */}
          {diagnostics.warnings.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                Warnings
              </h3>
              <div className="space-y-1.5">
                {diagnostics.warnings.map((w, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Export buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onExportMusicXml}
              className="min-h-[44px] rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Download className="h-4 w-4" />
              <span>Download MusicXML</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="min-h-[44px] rounded-xl border border-border bg-surface hover:bg-paper text-ink text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <FileCode className="h-4 w-4" />
              <span>Download JSON</span>
            </button>
          </div>

          {/* Logs */}
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
              Extraction &amp; Import Logs
            </h3>
            <pre className="rounded-xl border border-border bg-stone-900 text-stone-100 p-3 text-[11px] font-mono max-h-64 overflow-y-auto whitespace-pre-wrap">
              {diagnostics.logs.length > 0 ? diagnostics.logs.join('\n') : 'No logs recorded.'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  )
}
