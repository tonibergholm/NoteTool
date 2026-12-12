import { isSinging } from '../audio/syllables'
import { Tuning } from './Tuning'
import { credit, guideCredit } from '../audio/credits'
import { SoundPicker, type SoundProps } from './SoundPicker'
import { LoopReview, type PreviousLoops } from './LoopReview'
import { barLabel } from '../bar-labels'
import { expandRepeats, splitStaff } from '@notetool/shared'
import { importMusicXmlFile } from '../api/client'
import { singer, songName } from './Songs'
import type { MixPreset } from './VoiceMixer'
import { useState } from 'react'
import {
  ChevronRight,
  BookOpen,
  Play,
  Music2,
  Headphones,
  Download,
  Check,
  X
} from 'lucide-react'
import type { ScoreResultPayload, ScoreJobRecord } from '@notetool/shared'
import type { Passage } from '../practice'
import { makeEdition, exportBook } from '../edition'
import { fetchJobResult } from '../api/client'

export function Prepare({
  source,
  editions,
  partId,
  passages,
  warnings,
  onReady,
  close
}: {
  editions: ScoreJobRecord[]
  source: ScoreResultPayload
  partId: string
  passages: Passage[]
  warnings: number
  onReady: (edition: ScoreResultPayload) => void
  close: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [previousId, setPreviousId] = useState('')
  const existing = editions.find((j) => j.edition?.sourceId === source.job.jobId)
  const [permission, setPermission] = useState(false)
  const [checked, setChecked] = useState(false)
  const [title, setTitle] = useState(source.score.title)
  const [message, setMessage] = useState('')
  const [voice, setVoice] = useState(partId)
  const [selected, setSelected] = useState<Passage[]>([])
  const chords = source.score.parts.filter((p) => p.notes.some((note) => note.isChord))
  const multi = source.score.parts.filter((p) => new Set(p.notes.map((n) => n.voice)).size > 1)
  return (
    <div className="fixed inset-0 bg-black/40 z-50 grid place-items-center p-3">
      <form
        role="dialog"
        aria-label="Prepare edition"
        className="p-5 bg-white max-h-[92vh] overflow-auto max-w-lg w-full space-y-4 rounded-2xl text-sm"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            onReady(
              await makeEdition(
                source,
                title,
                message,
                voice,
                selected,
                previousId || undefined
              )
            )
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Prepare an edition</h2>
          <button type="button" className="p-3" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <p>
          This creates a read-only copy in your library. Future edits stay in the draft. Anyone
          using this library can open the copy.
        </p>
        <label className="block font-semibold">
          Title
          <input
            className="field"
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {existing ? (
          <p>
            New edition of <strong>{songName(existing)}</strong>. Singers can keep the earlier
            edition.
          </p>
        ) : (
          editions.some((j) => !j.archived) && (
            <label className="block font-semibold">
              Update an existing song
              <select
                className="field"
                value={previousId}
                onChange={(e) => setPreviousId(e.target.value)}
              >
                <option value="">Keep as a separate song</option>
                {editions
                  .filter((j) => !j.archived)
                  .map((j) => (
                    <option key={j.jobId} value={j.jobId}>
                      {songName(j)} · {new Date(j.createdAt).toLocaleString()}
                    </option>
                  ))}
              </select>
              {previousId && (
                <span className="text-sm font-normal">
                  Singers will see the update on the earlier edition. The rehearsal order stays
                  the same until you change it in This week.
                </span>
              )}
            </label>
          )
        )}
        <label className="block font-semibold">
          Suggested part
          <select className="field" value={voice} onChange={(e) => setVoice(e.target.value)}>
            {source.score.parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block font-semibold">
          Rehearsal instructions
          <textarea
            className="field"
            rows={3}
            maxLength={600}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <p className="font-semibold">Include named loops</p>
        {!passages.length && <p>Save a loop from the bar counter to include a passage.</p>}
        {passages.map((p) => (
          <label key={p.name} className="flex items-center gap-3 min-h-[44px]">
            <input
              type="checkbox"
              checked={selected.includes(p)}
              onChange={(e) =>
                setSelected(
                  e.target.checked ? [...selected, p] : selected.filter((s) => s !== p)
                )
              }
            />
            {p.name} · {p.start}–{p.end} · {Math.round(p.speed * 100)}%
          </label>
        ))}
        {!!warnings && (
          <p className="text-amber-900">
            Check {warnings} pitch or timing flags against the original before sharing.
          </p>
        )}
        {!!chords.length && (
          <p className="text-amber-900">
            Chord notes share one mixer channel in {chords.map((p) => p.name).join(', ')}.
            Separate these lines in a notation editor if singers need individual parts.
          </p>
        )}
        {!!multi.length && (
          <p className="text-amber-900">
            Multiple voices on the same staff play together. Split numbered voices into a new
            draft and verify each line before sharing.
            {multi.map((part) => (
              <button
                type="button"
                className="block py-3 text-brand-700 font-semibold"
                key={part.id}
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    const split = splitStaff(source.musicXml, part.id)
                    onReady(
                      await importMusicXmlFile(
                        new File([split], title + ' - split.musicxml'),
                        false
                      )
                    )
                  } catch (e) {
                    setError((e as Error).message)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                Split {part.name}
              </button>
            ))}
          </p>
        )}
        {/<(repeat|ending)\b|\b(dacapo|dalsegno|tocoda)=/.test(source.musicXml) && (
          <p className="text-amber-900">
            Playback follows written order. For simple repeats or paired endings, create a
            separate expanded draft and check the new order, tempo and bar numbers. Expand
            jumps manually in your notation editor.
            <button
              type="button"
              className="text-brand-700 py-3 font-semibold"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  const linear = expandRepeats(source.musicXml)
                  onReady(
                    await importMusicXmlFile(
                      new File([linear], title + ' - expanded.musicxml'),
                      false
                    )
                  )
                } catch (e) {
                  setError((e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              Create expanded draft
            </button>
          </p>
        )}
        <label className="flex items-center gap-3 min-h-[44px]">
          <input
            checked={permission}
            onChange={(e) => setPermission(e.target.checked)}
            type="checkbox"
            required
          />
          I can share this arrangement with everyone who has access to this choir library.
        </label>
        <label className="flex items-center gap-3 min-h-[44px]">
          <input
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            type="checkbox"
            required
          />
          I checked the notes, voice assignments and timing.
        </label>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <button
          disabled={!checked || !permission || busy}
          className="w-full bg-brand-600 text-white rounded-xl py-3 font-semibold disabled:opacity-40"
        >
          {busy ? 'Preparing…' : 'Save rehearsal edition'}
        </button>
      </form>
    </div>
  )
}

function scoreHasVoices(piece: ScoreResultPayload, partId: string) {
  const part = piece.score.parts.find((p) => p.id === partId)
  return (
    new Set(part?.notes.map((n) => n.voice)).size > 1 || part?.notes.some((n) => n.isChord)
  )
}
interface RehearsalProps extends SoundProps {
  onGuide: () => void
  guideActive: boolean
  target?: number
  previousLoops: PreviousLoops | null
  passages: Passage[]
  copyLoop: (loop: Passage) => void
  finishReview: () => void
  confirmSection: string
  plan: import('@notetool/shared').ChoirPlan
  piece: ScoreResultPayload
  partId: string
  speed: number
  bar: number
  offline: boolean
  editions: ScoreJobRecord[]
  onPart: (id: string) => void
  onChoose: (id: string) => Promise<void>
  onRange: (p: Passage) => void
  preset?: MixPreset
  onPreset: (preset: MixPreset) => void
  looping: boolean
  onRestart: () => void
  onStart: () => void
  onPitch: () => void
  onEnter: () => void
  onLibrary: () => void
}
export function Rehearsal(p: RehearsalProps) {
  const [fi, setFi] = useState(() => {
    try {
      return localStorage.getItem('choir.home.lang') === 'fi'
    } catch {
      return false
    }
  })
  const editor = !singer
  const ed = p.piece.job.edition!
  const updated =
    ed.sourceId &&
    p.editions
      .filter(
        (j) =>
          (j.edition?.seriesId ?? j.edition?.sourceId) === (ed.seriesId ?? ed.sourceId) &&
          j.createdAt > p.piece.job.createdAt
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const shared = scoreHasVoices(p.piece, p.partId)
  const [book, setBook] = useState<string[]>([p.piece.job.jobId])
  const [building, setBuilding] = useState(false)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const score = p.piece.score
  const change = async (id: string) => {
    try {
      await p.onChoose(id)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <div lang={fi ? 'fi' : 'en'} className="rehearsal fixed inset-0 z-30 overflow-auto">
      <div className="mx-auto max-w-4xl px-5 sm:px-10 pb-8">
        <nav className="flex items-center justify-between py-3 sm:py-5 border-b border-border">
          <strong className="inline-flex items-center gap-2 text-brand-700">
            <Music2 size={22} />
            Choir Noter
          </strong>
          <button
            className="ml-auto mr-4 px-2 text-sm text-brand-700 font-semibold"
            onClick={() => {
              setFi(!fi)
              try {
                localStorage.setItem('choir.home.lang', fi ? 'en' : 'fi')
              } catch {
                /* Private browsing */
              }
            }}
          >
            {fi ? 'English' : 'Suomi'}
          </button>
          {
            <button
              className="inline-flex gap-2 items-center text-sm font-semibold"
              onClick={p.onLibrary}
            >
              <BookOpen size={18} />
              {fi ? 'Laulut' : 'Songs'}
            </button>
          }
        </nav>
        {p.previousLoops && (
          <LoopReview
            previous={p.previousLoops}
            measures={score.measures}
            current={p.passages}
            save={p.copyLoop}
            close={p.finishReview}
          />
        )}
        {updated && (
          <section className="bg-brand-50 rounded-xl p-3 mt-4 text-sm">
            <strong>New edition available · {songName(updated)}</strong>
            <p>{updated.edition?.instruction}</p>
            <p>
              Open the new edition to review your loops. Your original loops and notes stay
              here.
            </p>
            <button
              className="text-brand-700 font-semibold"
              onClick={() => void change(updated.jobId)}
            >
              Open new edition
            </button>
          </section>
        )}
        <div className="relative py-6 sm:py-9">
          <svg className="staff-art" viewBox="0 0 310 180" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => (
              <path
                key={i}
                d={`M2 ${115 + i * 11} C95 ${130 + i * 11} 175 ${-15 + i * 11} 320 ${40 + i * 11}`}
                fill="none"
                stroke="currentColor"
              />
            ))}
            <g fill="currentColor" stroke="currentColor" strokeWidth="2">
              <ellipse cx="92" cy="112" rx="8" ry="5" transform="rotate(-20 92 112)" />
              <path d="M99 110V64L146 36V81" fill="none" />
              <path d="M99 64L146 36V42L99 70Z" />
              <ellipse cx="139" cy="83" rx="8" ry="5" transform="rotate(-20 139 83)" />
              <ellipse cx="208" cy="52" rx="8" ry="5" transform="rotate(-20 208 52)" />
              <path d="M215 51V8" />
            </g>
          </svg>
          <p className="kicker">
            {fi
              ? p.offline
                ? 'Tällä laitteella'
                : 'Harjoitusversio'
              : p.offline
                ? 'On this device'
                : 'Rehearsal edition'}{' '}
            · {score.measures.length} {fi ? 'tahtia' : 'bars'}· {score.defaultTempoBpm} BPM
          </p>
          <h1 className="relative">{songName(p.piece.job)}</h1>
          <p className="text-muted text-sm">{score.composer}</p>
          <p className="mt-4 leading-relaxed max-w-lg whitespace-pre-wrap">{ed.instruction}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap pb-6">
          <label className="inline-flex gap-2 items-center px-3 rounded-xl bg-amber-100 text-amber-950 font-semibold">
            <Headphones size={18} />
            <select
              aria-label="My section"
              className="bg-transparent min-h-[48px] max-w-[42vw]"
              value={p.partId}
              onChange={(e) => p.onPart(e.target.value)}
            >
              {score.parts.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={p.target === undefined}
            onClick={p.onPitch}
            className="px-3 bg-white border border-border rounded-xl font-semibold text-sm"
          >
            {fi ? 'Kuuntele lähtöääni' : 'Hear pitch'}
          </button>
          <button
            onClick={p.onStart}
            className="px-5 bg-brand-600 rounded-xl text-white font-semibold inline-flex gap-2 items-center"
          >
            <Play size={16} fill="currentColor" />
            {fi
              ? p.looping
                ? 'Jatka toistoa'
                : p.bar === 1
                  ? 'Aloita'
                  : 'Jatka'
              : p.looping
                ? 'Resume loop'
                : p.bar === 1
                  ? 'Start'
                  : 'Resume'}{' '}
            · {Math.round(p.speed * 100)}%
          </button>
          <button onClick={p.onEnter} className="text-brand-600 px-2 font-semibold text-sm">
            {fi ? 'Näytä nuotit' : 'View score'}
          </button>
        </div>
        {shared && (
          <p className="bg-amber-100 rounded-xl p-3 mb-3 text-sm">
            This staff includes simultaneous notes or multiple voices. Only me plays the whole
            staff.
          </p>
        )}
        {p.confirmSection && (
          <section className="bg-amber-100 rounded-xl p-4 mb-4 text-sm">
            <p>
              Your usual section, {p.confirmSection}, has no unique match in this score. Choose
              your line above and check the starting pitch.
            </p>
            <button
              className="font-semibold text-brand-700 py-2"
              onClick={() => p.onPart(p.partId)}
            >
              Use {score.parts.find((part) => part.id === p.partId)?.name}
            </button>
          </section>
        )}
        <div className="flex flex-wrap gap-2 items-center mb-6 text-sm font-semibold">
          <div
            role="group"
            aria-label="Voice balance"
            className="inline-flex bg-white rounded-xl border border-border p-1"
          >
            {(
              [
                ['my-solo', fi ? 'Vain minä' : 'Only me'],
                ['my-loud', fi ? 'Kuoron kanssa' : 'With choir'],
                ['my-muted', fi ? 'Ilman minua' : 'Without me']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={
                  'px-3 rounded-lg ' +
                  (p.preset === id ? 'bg-brand-100 text-brand-700' : 'text-muted')
                }
                aria-pressed={p.preset === id}
                onClick={() => p.onPreset(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <SoundPicker
            finnish={fi}
            room={p.room}
            onRoomChange={p.onRoomChange}
            soundMode={p.soundMode}
            onSoundModeChange={p.onSoundModeChange}
          />
          {(p.looping || p.bar > 1) && (
            <button className="px-2 text-brand-700" onClick={p.onRestart}>
              {fi ? 'Aloita alusta' : 'Play all from bar 1'}
            </button>
          )}
        </div>
        {score.guide && (
          <section className="mb-4 flex flex-wrap items-center gap-3 text-sm">
            <button
              aria-pressed={p.guideActive}
              onClick={p.onGuide}
              className="bg-brand-100 text-brand-700 rounded-xl px-4 font-semibold inline-flex gap-2 items-center"
            >
              {p.guideActive && <Check size={16} />}
              {fi ? 'Käytä lauluopasta' : 'Use natural voices'} ·{' '}
              {Math.round(score.guide.tempoScale * 100)}%
            </button>
            <span className="text-muted">
              {fi
                ? 'Englanti · 1. säkeistö · Alkuperäinen oktaavi'
                : 'English · Verse 1 · Original octave'}
            </span>
            <span className="text-muted text-xs">Vocal: CHiAKi (DiffSinger)</span>
          </section>
        )}
        {isSinging(p.soundMode) && !(score.guide && p.soundMode === 'sing-eng') && (
          <p className="text-sm text-muted mb-4" role="status">
            {score.parts.find((part) => part.id === p.partId)?.notes.some((n) => n.lyric)
              ? fi
                ? 'Sanat lauletaan synteettisesti. Harjoittele ensin hitaasti valinnalla Vain minä.'
                : 'Sampled vowels and synthetic consonants. Try Only me at a slower tempo to hear the syllables.'
              : fi
                ? 'Tälle äänelle ei ole sanoja. Kuulet a-vokaalin.'
                : 'No lyrics on this staff. You’ll hear Ah.'}
          </p>
        )}
        {p.target !== undefined && <Tuning key={p.partId} target={p.target} fi={fi} />}
        {ed.passages.length > 0 && (
          <section>
            <h2 className="kicker pb-2">
              {fi ? 'Harjoittele jaksoissa' : 'Practice in sections'}
            </h2>
            {ed.passages.map((s, i) => (
              <button key={i} className="section-link" onClick={() => p.onRange(s)}>
                <span className="text-brand-600 font-mono">0{i + 1}</span>
                <strong className="flex-1">
                  {s.name}
                  <small className="block text-muted font-normal">
                    {fi ? 'Tahdit ' : 'Bars '}
                    {barLabel(score.measures[s.start - 1])}–
                    {barLabel(score.measures[s.end - 1])}
                  </small>
                </strong>
                <span>{Math.round(s.speed * 100)}%</span>
                <ChevronRight size={18} />
              </button>
            ))}
          </section>
        )}
        {!!p.plan.order.length && !building && (
          <section className="mt-6">
            <h2 className="kicker mb-2">
              {fi ? 'Tällä viikolla' : 'This week'}{' '}
              {p.plan.date && ' · ' + new Date(p.plan.date).toLocaleString()}
            </h2>
            <p className="mb-3 text-sm">{p.plan.message}</p>
            {p.plan.order
              .map((id) => p.editions.find((j) => j.jobId === id))
              .map(
                (j) =>
                  j && (
                    <button
                      key={j.jobId}
                      className="section-link"
                      onClick={() => void change(j.jobId)}
                    >
                      <span className="flex-1">{songName(j)}</span>
                      {j.jobId === p.piece.job.jobId ? <Check /> : <ChevronRight />}
                    </button>
                  )
              )}
          </section>
        )}
        {building && (
          <section>
            <h2 className="kicker mt-6 mb-2">Select in rehearsal order</h2>
            {p.editions.map((e) => (
              <button
                key={e.jobId}
                className="section-link"
                onClick={() =>
                  setBook(
                    book.includes(e.jobId)
                      ? book.filter((id) => id !== e.jobId)
                      : [...book, e.jobId]
                  )
                }
              >
                <span className="flex-1">
                  {songName(e)} · {new Date(e.createdAt).toLocaleDateString()}
                </span>
                {book.includes(e.jobId) ? book.indexOf(e.jobId) + 1 : 'Add'}
              </button>
            ))}
          </section>
        )}
        {error && (
          <p role="alert" className="text-red-800">
            {error}
          </p>
        )}
        {editor && !p.offline && (
          <div className="mt-5 text-sm text-brand-700 font-semibold">
            {building && (
              <p className="text-muted font-normal">
                Includes the music and instructions. Share only with authorized singers. The
                downloaded file works without the editor and cannot be recalled.
              </p>
            )}
            <button
              disabled={exporting || (building && !book.length)}
              className="inline-flex items-center gap-2"
              onClick={async () => {
                if (!building) {
                  if (p.plan.order.length && p.plan.order.includes(p.piece.job.jobId))
                    setBook(p.plan.order)
                  setBuilding(true)
                  return
                }
                setExporting(true)
                try {
                  await exportBook(await Promise.all(book.map(fetchJobResult)))
                  setBuilding(false)
                } catch (e) {
                  setError((e as Error).message)
                } finally {
                  setExporting(false)
                }
              }}
            >
              <Download size={17} />
              {building ? 'Download HTML book' : 'Create rehearsal book'}
            </button>
            {building && (
              <button className="ml-4" onClick={() => setBuilding(false)}>
                Cancel
              </button>
            )}
          </div>
        )}
        <details className="text-xs text-muted mt-6">
          <summary className="py-3 cursor-pointer">
            {fi ? 'Ääninäytteiden tiedot' : 'Voice sample credits'}
          </summary>
          <p className="break-words">{credit}</p>
          {score.guide && <p className="break-words">{guideCredit}</p>}
        </details>
      </div>
    </div>
  )
}
