import { SoundPicker, type SoundProps } from './SoundPicker'
import { useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  Headphones,
  Type,
  ListMusic,
  Music2,
  Pause,
  Play,
  Repeat,
  Settings2,
  SkipBack,
  Square,
  Trash2,
  X
} from 'lucide-react'
import type { Passage } from '../practice'
import type { PlaybackSnapshot } from '../audio/audio-provider'

interface Props extends SoundProps {
  lyrics: boolean
  onLyrics?: () => void
  title: string
  part: string
  focus: boolean
  snapshot: PlaybackSnapshot
  total: number
  start: number
  end: number
  speed: number
  loop: boolean
  pick: () => void
  mix: () => void
  share?: (start: number, end: number) => string
  labels: string[]
  sections: { name: string; start: number; end: number }[]
  report?: (text: string) => Promise<void>
  zoom: number
  setZoom: (v: number) => void
  count: boolean
  metronome: boolean
  toggle: (key: 'metronomeEnabled' | 'countInEnabled', value: boolean) => void
  ramp: boolean
  setRamp: (enabled: boolean) => void
  meter: string
  reviewCount: number
  pitchBar?: number
  note: string
  onNote: (value: string) => void
  passages: Passage[]
  onSongs: () => void
  onLibrary: () => void
  onReview: () => void
  onMixer: () => void
  onTools?: () => void
  onFocus: () => void
  onPitch: () => void
  onPlay: () => void
  onStop: () => void
  onSeek: (n: number) => void
  onSpeed: (speed: number) => void
  onRange: (start: number, end: number, repeat: boolean, speed: number) => void
  onSave: (items: Passage[]) => void
}

export function PracticeBar(p: Props) {
  const [open, setOpen] = useState(false)
  const playing = p.snapshot.status === 'playing'
  const bar = p.snapshot.currentMeasure
  const label = playing ? 'Pause' : p.snapshot.status === 'paused' ? 'Resume' : 'Play'
  return (
    <>
      <header className="practice-row bg-white border-b border-border">
        <button className="text-brand-700 bg-brand-50" onClick={p.onSongs}>
          <BookOpen />
          Songs
        </button>
        <button
          onClick={p.onLibrary}
          aria-label="Open music library"
          className="min-w-0 flex-1 justify-start"
        >
          <span className="truncate">{p.title}</span>
          <ChevronDown />
        </button>
        {p.reviewCount > 0 && (
          <button
            className="text-amber-900 bg-amber-50"
            onClick={p.onReview}
            aria-label={`Review ${p.reviewCount} bars`}
          >
            <span className="hidden sm:inline">Review</span>
            <AlertTriangle /> {p.reviewCount}
          </button>
        )}
        <button
          className="bg-mypart-100 text-mypart-700 max-w-[32%]"
          onClick={p.onMixer}
          aria-label={`Voice mixer, ${p.part}`}
        >
          <Headphones />
          <span className="truncate">{p.part}</span>
        </button>
        {p.onLyrics && (
          <button
            aria-pressed={p.lyrics}
            className={p.lyrics ? 'bg-brand-100 text-brand-700' : ''}
            aria-label="Follow lyrics"
            onClick={p.onLyrics}
          >
            <Type />
            <span className="hidden sm:inline">{p.lyrics ? 'Score' : 'Lyrics'}</span>
          </button>
        )}
        {p.onTools && (
          <button onClick={p.onTools} aria-label="Score and audio tools">
            <Settings2 />
            <span className="hidden lg:inline">Tools</span>
          </button>
        )}
      </header>
      {p.note && (
        <button
          className="order-last bg-amber-100 px-4 py-2 text-sm truncate"
          onClick={() => {
            if (playing) p.onPlay()
            setOpen(true)
          }}
        >
          My note · {p.note}
        </button>
      )}
      <footer className="practice-row order-last bg-white border-t border-border">
        <button
          onClick={p.onPlay}
          aria-label={label}
          className="bg-brand-600 text-white sm:min-w-[100px]"
        >
          {playing ? <Pause /> : <Play />}
          <span className="hidden sm:inline">{label}</span>
        </button>
        <button onClick={p.onStop} aria-label="Stop playback">
          <Square />
        </button>
        <button
          onClick={() => p.onSeek(Math.max(p.start, bar - 1))}
          aria-label="Previous bar"
          className="previous"
        >
          <SkipBack />
        </button>
        <button
          className="bg-paper whitespace-nowrap"
          onClick={() => {
            if (playing) p.onPlay()
            setOpen(true)
          }}
          aria-label={`Choose bar or loop, bar ${bar} of ${p.total}`}
        >
          {p.snapshot.isCountIn ? 'Count in' : `Bar ${p.labels[bar - 1] ?? bar}`}
          <span className="hidden lg:inline text-muted">
            {' '}
            / {p.total} · {p.meter}
          </span>
          <Repeat className={p.loop ? 'text-brand-600' : 'text-muted'} />
          {p.loop && (
            <span className="hidden sm:inline">
              {p.start}–{p.end}
            </span>
          )}
        </button>
        <select
          aria-label="Practice speed"
          value={Math.round(p.speed * 100)}
          onChange={(e) => p.onSpeed(Number(e.target.value) / 100)}
        >
          {Array.from({ length: 31 }, (_, i) => 50 + 5 * i).map((v) => (
            <option key={v} value={v}>
              {v}%
            </option>
          ))}
        </select>
        <button
          onClick={p.onPitch}
          disabled={!p.pitchBar}
          aria-label="Hear starting pitch"
          title={p.pitchBar ? `First pitch from bar ${p.pitchBar}` : 'No entrance in range'}
        >
          <Music2 />
          <span className="hidden sm:inline">Pitch</span>
        </button>
        <button
          onClick={() => {
            if (p.lyrics) p.onLyrics?.()
            else p.onFocus()
          }}
          aria-pressed={p.focus}
          aria-label="Show my staff only"
          className="ml-auto bg-paper"
        >
          <ListMusic />
          <span className="hidden sm:inline">
            {p.lyrics ? 'Score' : p.focus ? 'Full score' : 'My staff'}
          </span>
        </button>
      </footer>
      {open && <Passages {...p} close={() => setOpen(false)} />}
    </>
  )
}

function Passages(p: Props & { close: () => void }) {
  const [start, setStart] = useState(p.loop ? p.start : p.snapshot.currentMeasure)
  const [end, setEnd] = useState(p.loop ? p.end : Math.min(p.total, start + 3))
  const [note, setNote] = useState(p.note)
  const [link, setLink] = useState('')
  const [report, setReport] = useState('')
  const [message, setMessage] = useState('')
  const [name, setName] = useState('')
  const options = Array.from({ length: p.total }, (_, i) => (
    <option key={i} value={i + 1}>
      {p.labels[i]}
    </option>
  ))
  const apply = (a: number, b: number, speed: number) => {
    p.onRange(a, b, true, speed)
    p.close()
  }
  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3"
      onKeyDown={(e) => {
        if (e.key === 'Escape') p.close()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Practice passage"
        className="rounded-2xl bg-white max-w-md w-full p-5 max-h-[90vh] overflow-auto space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Practice passage</h2>
          <button className="p-3" aria-label="Close passage" onClick={p.close}>
            <X size={20} />
          </button>
        </div>
        <button
          className="py-2 text-brand-700 text-sm font-semibold"
          onClick={() => {
            p.pick()
            p.close()
          }}
        >
          Select first and last bars on the score
        </button>
        {p.sections.length > 0 && (
          <div>
            <p className="text-sm font-semibold">Choose a rehearsal section</p>
            <div className="flex flex-wrap gap-2 mt-2">
              {p.sections.map((section) => (
                <button
                  key={section.start}
                  className="min-w-[44px] min-h-[44px] rounded-xl px-3 bg-brand-50 text-brand-700 font-semibold"
                  aria-pressed={start === section.start && end === section.end}
                  onClick={() => {
                    setStart(section.start)
                    setEnd(section.end)
                  }}
                >
                  {section.name} · {section.start}–{section.end}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 text-sm font-semibold">
          <label>
            From bar
            <select
              autoFocus
              className="field"
              value={start}
              onChange={(e) => {
                const n = Number(e.target.value)
                setStart(n)
                setEnd(Math.max(n, end))
              }}
            >
              {options}
            </select>
          </label>
          <label>
            Through bar
            <select
              className="field"
              value={end}
              onChange={(e) => {
                const n = Number(e.target.value)
                setEnd(n)
                setStart(Math.min(n, start))
              }}
            >
              {options}
            </select>
          </label>
        </div>
        <input
          className="field"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name to save this loop (optional)"
          aria-label="Loop name"
        />
        <div className="flex gap-2 text-sm font-semibold">
          <button
            className="flex-1 rounded-xl bg-paper min-h-[48px]"
            onClick={() => {
              p.onRange(start, p.total, false, p.speed)
              p.close()
            }}
          >
            Go to bar {p.labels[start - 1]}
          </button>
          <button
            className="flex-1 rounded-xl bg-brand-600 text-white"
            onClick={() => {
              const title = name.trim()
              if (title)
                p.onSave([
                  { name: title, start, end, speed: p.speed },
                  ...p.passages.filter((item) => item.name !== title)
                ])
              apply(start, end, p.speed)
            }}
          >
            {name.trim() ? 'Save & loop' : 'Loop'} {p.labels[start - 1]}–{p.labels[end - 1]}
          </button>
        </div>
        {(p.loop || p.start !== 1 || p.end !== p.total) && (
          <button
            className="min-h-[44px] text-brand-700 font-semibold"
            onClick={() => {
              p.onRange(p.snapshot.currentMeasure, p.total, false, p.speed)
              p.close()
            }}
          >
            Clear passage and keep my place
          </button>
        )}
        <label className="block text-sm font-semibold">
          My note · {p.part} · bar {p.labels[p.snapshot.currentMeasure - 1]}
          <input
            className="field"
            placeholder="Breathe before the entrance…"
            maxLength={180}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">Saved on this device only</span>
          <button
            className="text-brand-700 font-semibold min-h-[44px]"
            disabled={p.note === note.trim()}
            onClick={() => {
              p.onNote(note.trim())
              p.close()
            }}
          >
            {note.trim() ? 'Save note' : 'Remove note'}
          </button>
        </div>
        <details className="text-sm">
          <summary className="font-semibold text-brand-700 py-2 cursor-pointer">
            Sound and score size
          </summary>
          <SoundPicker
            room={p.room}
            onRoomChange={p.onRoomChange}
            soundMode={p.soundMode}
            onSoundModeChange={p.onSoundModeChange}
          />
          <label className="flex gap-2 py-3">
            <input
              type="checkbox"
              checked={p.count}
              onChange={(e) => p.toggle('countInEnabled', e.target.checked)}
            />
            One-bar count-in
          </label>
          <label className="flex gap-2 py-3">
            <input
              type="checkbox"
              checked={p.metronome}
              onChange={(e) => p.toggle('metronomeEnabled', e.target.checked)}
            />
            Metronome
          </label>
          <label>
            Score size · {Math.round(p.zoom * 100)}%
            <input
              className="w-full choir-slider"
              type="range"
              min="0.55"
              max="1.5"
              step="0.05"
              value={p.zoom}
              onChange={(e) => p.setZoom(+e.target.value)}
            />
          </label>
        </details>
        <label className="flex items-center gap-2 min-h-[44px] text-sm">
          <input
            type="checkbox"
            checked={p.ramp}
            onChange={(e) => p.setRamp(e.target.checked)}
          />
          Speed up 5% after each loop, up to 100%
        </label>
        <div className="flex items-center gap-4 text-brand-700 text-sm font-semibold">
          <button
            className="py-3"
            onClick={() => {
              try {
                p.mix()
                setMessage('WAV prepared.')
              } catch (e) {
                setMessage((e as Error).message)
              }
            }}
          >
            Download active mix · WAV
          </button>
          {p.share && (
            <button className="py-3" onClick={() => setLink(p.share!(start, end))}>
              Passage link
            </button>
          )}
        </div>
        {link && (
          <label className="block text-xs">
            Copy this link for singers on the same network
            <input
              className="field"
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
            />
          </label>
        )}
        {message && <p role="status">{message}</p>}
        {p.report && (
          <details className="text-sm">
            <summary className="py-2 cursor-pointer text-brand-700 font-semibold">
              Report a problem in bar {p.labels[p.snapshot.currentMeasure - 1]} · {p.part}
            </summary>
            <textarea
              value={report}
              placeholder="What should the director check?"
              className="field"
              maxLength={500}
              onChange={(e) => setReport(e.target.value)}
            />
            <button
              disabled={!report.trim()}
              className="py-3 text-brand-700 font-semibold"
              onClick={async () => {
                try {
                  await p.report!(report)
                  setMessage('Report saved for the director.')
                  setReport('')
                } catch (e) {
                  setMessage((e as Error).message)
                }
              }}
            >
              Send report
            </button>
          </details>
        )}
        {p.passages.length > 0 && (
          <h3 className="text-xs uppercase tracking-wide text-muted font-semibold">
            Saved on this device
          </h3>
        )}
        {p.passages.map((item, index) => (
          <div key={item.name} className="flex items-center border-t border-border">
            <button
              className="flex-1 min-w-0 truncate text-left py-3 font-semibold"
              onClick={() => apply(item.start, item.end, item.speed)}
            >
              {item.name}
              <span className="block text-xs text-muted">
                Bars {p.labels[item.start - 1]}–{p.labels[item.end - 1]} ·{' '}
                {Math.round(item.speed * 100)}%
              </span>
            </button>
            <button
              className="p-3"
              aria-label={`Remove ${item.name}`}
              onClick={() => p.onSave(p.passages.filter((_, i) => i !== index))}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </section>
    </div>
  )
}
