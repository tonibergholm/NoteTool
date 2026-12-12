import { Singers } from './Singers'
import { localFetch, appPath, hosted, base } from '../paths'
import { useEffect, useState, useRef } from 'react'
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  MoreHorizontal,
  Plus,
  Search,
  X
} from 'lucide-react'
import type {
  ScoreJobRecord as Job,
  ChoirPlan,
  Correction,
  ScoreResultPayload
} from '@notetool/shared'
import { portable } from '../edition'
import {
  downloads,
  downloaded,
  downloadScore,
  removeDownload,
  type Download
} from '../offline'

const query = new URLSearchParams(location.search)
export function useDirectorAccess() {
  singer = query.has('edition') || query.has('songs')
}
export let singer =
  hosted ||
  !!portable.length ||
  query.has('edition') ||
  query.has('songs') ||
  !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
export function songName(job: Job) {
  return (
    job.libraryName ||
    job.edition?.title ||
    job.fileName.replace(/\.(musicxml|xml|mxl|pdf)$/i, '')
  )
}
export async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await localFetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'Please try again.')
  return data
}
export type SongList = { jobs: Job[]; plan: ChoirPlan }
export function Songs({
  tabletOrigin,
  resume,
  current,
  jobs,
  plan,
  close,
  add,
  open,
  loadCopy,
  refresh
}: {
  tabletOrigin: string
  resume?: { label: string; play: () => void }
  current: ScoreResultPayload | null
  jobs: Job[]
  plan: ChoirPlan
  close: () => void
  add: () => void
  open: (id: string) => Promise<void>
  loadCopy: (p: ScoreResultPayload) => void
  refresh: () => Promise<unknown>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    const previous = document.activeElement
    if (el.showModal) el.showModal()
    else el.setAttribute('open', '')
    return () => {
      el.close?.()
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [])
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('Songs')
  const [editing, setEditing] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(plan)
  const [reports, setReports] = useState<Correction[]>([])
  const [copies, setCopies] = useState<Download[]>([])
  useEffect(() => setDraft(plan), [plan])
  useEffect(() => {
    if (!singer)
      void api<Correction[]>('/api/reports')
        .then(setReports)
        .catch(() => {})
    if (!portable.length)
      void downloads()
        .then(setCopies)
        .catch(() => {})
  }, [])
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const modify = (job: Job, body: object) =>
    run(async () => {
      await api('/api/jobs/' + job.jobId + '/library', 'PATCH', body)
      setEditing('')
      await refresh()
    })
  const order = draft.order
  const ordered = order
    .map((id) => jobs.find((j) => j.jobId === id))
    .filter((j): j is Job => !!j)
  const matches = (text: string) =>
    text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  const all = jobs.filter(
    (j) =>
      j.status === 'done' &&
      j.sourceType !== 'sample' &&
      matches(songName(j) + ' ' + j.fileName)
  )
  const available = all.filter((j) => !j.archived && j.edition)
  const move = (i: number, d: number) => {
    const next = order.slice()
    next.splice(i + d, 0, ...next.splice(i, 1))
    setDraft({ ...draft, order: next })
  }
  const rows = (list: Job[]) =>
    list.map((job) => {
      const id = job.jobId
      const title = songName(job)
      const active = current?.job.jobId === id
      return (
        <article key={id} className="border-b border-border">
          <div className="flex items-center gap-2">
            <button
              className="text-left min-w-0 flex-1 py-3 flex items-center gap-3"
              onClick={() =>
                void run(async () => {
                  await open(id)
                  close()
                })
              }
            >
              <span className="flex-1 min-w-0">
                <strong className="block break-words">{title}</strong>
                <small className="block text-muted">
                  {job.archived ? 'Archived' : job.edition ? 'Rehearsal edition' : 'Draft'} ·{' '}
                  {new Date(job.createdAt).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  })}
                  {copies.some((c) => c.jobId === id) ? ' · Downloaded' : ''}
                </small>
              </span>
              {active ? <Check className="text-brand-600" /> : <ChevronRight size={17} />}
            </button>
            {!singer && (
              <button
                className="p-3 text-brand-700"
                aria-label={'Manage ' + title}
                onClick={() => {
                  setEditing(editing === id ? '' : id)
                  setName(title)
                }}
              >
                <MoreHorizontal />
              </button>
            )}
          </div>
          {editing === id && (
            <div className="p-3 rounded-xl bg-paper mb-3 text-sm space-y-2">
              <p className="break-all text-muted">
                {job.fileName} · {job.patchCount} edits
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void modify(job, { name })
                }}
                className="flex items-center gap-2"
              >
                <input
                  className="field flex-1 min-w-0"
                  aria-label="Library name"
                  maxLength={100}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <button className="p-3 font-semibold text-brand-700">Rename</button>
              </form>
              {job.edition && (
                <p>
                  Renaming changes the library label. Archiving removes access to this edition
                  from the live singer library. Downloaded copies remain.
                </p>
              )}
              <div className="flex flex-wrap gap-4 items-center text-brand-700 font-semibold">
                <button
                  className="flex gap-2 items-center py-3"
                  onClick={() => void modify(job, { archived: !job.archived })}
                >
                  <Archive size={16} />
                  {job.archived ? 'Restore' : 'Archive'}
                </button>
                <a href={appPath('/api/jobs/' + id + '/musicxml')} download>
                  Download MusicXML
                </a>
                {job.edition && !job.archived && (
                  <button
                    onClick={() => {
                      setTab('This week')
                      if (!order.includes(id)) setDraft({ ...draft, order: [...order, id] })
                    }}
                  >
                    Plan rehearsal
                  </button>
                )}
              </div>
            </div>
          )}
        </article>
      )
    })
  const section = (title: string, list: Job[]) =>
    list.length ? (
      <section className="mt-5">
        <h3 className="kicker">{title}</h3>
        {rows(list)}
      </section>
    ) : null
  const catalog = available.filter((j) => !plan.order.includes(j.jobId))
  if (!portable.length)
    catalog.sort((a, b) =>
      songName(a).localeCompare(songName(b), undefined, { numeric: true })
    )
  return (
    <dialog ref={dialog} onCancel={close} className="songs-window" aria-label="Songs">
      <div className="bg-white w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        <header className="px-5 pt-4 border-b border-border">
          <div className="flex items-center gap-3">
            <h2 className="flex-1 text-2xl font-bold">Songs</h2>
            {!singer && (
              <button
                onClick={add}
                className="bg-brand-600 text-white flex items-center gap-1 py-3 px-4 rounded-xl font-semibold text-sm"
              >
                <Plus size={18} />
                Add song
              </button>
            )}
            <button aria-label="Close songs" className="p-3" onClick={close}>
              <X size={21} />
            </button>
          </div>
          {tab !== 'Singers' && (
            <label className="flex items-center gap-2 bg-paper rounded-xl px-3 my-3">
              <Search size={18} />
              <input
                type="search"
                className="py-3 bg-transparent w-full"
                aria-label="Find a song"
                placeholder="Find a song…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          )}
          {(!singer || copies.length > 0) && (
            <div className="flex gap-4 overflow-x-auto">
              {[
                'Songs',
                ...(singer
                  ? []
                  : [
                      'Drafts',
                      'This week',
                      ...(hosted ? ['Singers'] : []),
                      'Archive',
                      'Reports'
                    ]),
                ...(copies.length ? ['Offline'] : [])
              ].map((t) => (
                <button
                  key={t}
                  className={
                    'text-sm font-semibold py-3 whitespace-nowrap border-b-2 ' +
                    (tab === t
                      ? 'text-brand-700 border-brand-600'
                      : 'border-transparent text-muted')
                  }
                  onClick={() => {
                    setTab(t)
                    setEditing('')
                    setError('')
                  }}
                >
                  {t}
                  {t === 'Reports' && reports.length ? ' · ' + reports.length : ''}
                </button>
              ))}
            </div>
          )}
        </header>
        {error && (
          <p role="alert" className="text-sm text-red-800 px-5 pt-2">
            {error}
          </p>
        )}
        <fieldset disabled={busy} className="min-h-0 overflow-y-auto px-5 pb-8">
          {tab === 'Songs' && (
            <>
              {hosted && (
                <button
                  className="float-right text-sm py-3 px-2 text-brand-700"
                  onClick={() =>
                    void run(async () => {
                      await api('/api/logout', 'POST')
                      await caches?.delete('choir-downloads-v1')
                      location.replace(base)
                    })
                  }
                >
                  Kirjaudu ulos
                </button>
              )}
              {resume &&
                current &&
                !search.trim() &&
                (available.some((j) => j.jobId === current.job.jobId) ||
                  copies.some((j) => j.jobId === current.job.jobId)) && (
                  <button
                    className="flex items-center justify-between gap-3 text-left w-full rounded-xl bg-brand-600 text-white mt-3 p-4"
                    onClick={resume.play}
                  >
                    <span className="min-w-0">
                      <strong className="block truncate">{songName(current.job)}</strong>
                      <small>{resume.label}</small>
                    </span>
                    <strong className="shrink-0">Resume ▶</strong>
                  </button>
                )}
              {(plan.date || plan.message) && (
                <div className="bg-brand-50 rounded-xl p-4 mt-4">
                  <strong>
                    {plan.date ? new Date(plan.date).toLocaleString() : 'Rehearsal'}
                  </strong>
                  <p className="whitespace-pre-wrap">{plan.message}</p>
                </div>
              )}
              {!singer && (
                <details className="text-sm mt-4">
                  <summary className="cursor-pointer font-semibold text-brand-700 py-2">
                    Open on a tablet
                  </summary>
                  {hosted ? (
                    <p>Share this link with singers who have a choir key.</p>
                  ) : (
                    <p>
                      Open this address on the same trusted Wi-Fi. All prepared editions are
                      visible to other devices on this network.
                    </p>
                  )}
                  <input
                    className="field"
                    aria-label="Tablet songs address"
                    value={tabletOrigin + '/?songs=1'}
                    readOnly
                    onFocus={(e) => e.target.select()}
                  />
                </details>
              )}
              {section(
                'This week',
                plan.order.flatMap((id) => available.filter((j) => j.jobId === id))
              )}
              {section(
                portable.length
                  ? 'Rehearsal book'
                  : plan.order.length
                    ? 'More songs'
                    : 'All songs',
                catalog
              )}
              {!available.length && !all.some((j) => !singer && !j.archived) && (
                <p className="py-5 text-muted">
                  {search
                    ? 'No matching songs.'
                    : singer
                      ? copies.length
                        ? 'Open Offline to choose a saved song.'
                        : 'No rehearsal editions available.'
                      : 'Add a song or prepare a rehearsal edition from a draft.'}
                </p>
              )}
              {!singer &&
                section(
                  'Drafts',
                  all.filter((j) => !j.archived && !j.edition)
                )}
            </>
          )}
          {['Drafts', 'Archive'].includes(tab) &&
            (section(
              tab,
              all.filter((j) => (tab === 'Archive' ? j.archived : !j.archived && !j.edition))
            ) || <p className="py-5">Nothing here yet.</p>)}
          {tab === 'This week' && (
            <div className="space-y-3 mt-4 text-sm">
              <label className="block">
                Next rehearsal
                <input
                  type="datetime-local"
                  value={draft.date}
                  className="field"
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              <label className="block">
                Director’s note
                <textarea
                  className="field"
                  value={draft.message}
                  maxLength={600}
                  onChange={(e) => setDraft({ ...draft, message: e.target.value })}
                />
              </label>
              {ordered.map((j, i) => (
                <div key={j.jobId} className="flex items-center gap-2 border-b border-border">
                  <strong className="flex-1">
                    {i + 1}. {songName(j)}
                  </strong>
                  <button
                    aria-label="Move up"
                    className="p-3 disabled:opacity-30"
                    disabled={!i}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp size={18} />
                  </button>
                  <button
                    className="p-3 disabled:opacity-30"
                    aria-label="Move down"
                    disabled={i === order.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown size={18} />
                  </button>
                  <button
                    className="p-3"
                    aria-label="Remove from rehearsal"
                    onClick={() =>
                      setDraft({ ...draft, order: order.filter((id) => id !== j.jobId) })
                    }
                  >
                    <X size={18} />
                  </button>
                </div>
              ))}
              <button
                className="py-3 px-4 bg-brand-600 rounded-xl text-white font-semibold"
                onClick={() =>
                  void run(async () => {
                    await api('/api/plan', 'PUT', draft)
                    await refresh()
                    setTab('Songs')
                    setSearch('')
                  })
                }
              >
                Save rehearsal
              </button>
              <p className="text-muted">
                All active rehearsal editions are available to singers. Choose which ones
                appear first.
              </p>
              {available
                .filter((j) => !order.includes(j.jobId))
                .map((j) => (
                  <button
                    key={j.jobId}
                    className="block py-3 text-brand-700"
                    onClick={() => setDraft({ ...draft, order: [...order, j.jobId] })}
                  >
                    + {songName(j)} · {new Date(j.createdAt).toLocaleString()}
                  </button>
                ))}
            </div>
          )}
          {tab === 'Singers' && hosted && !singer && <Singers api={api} />}
          {tab === 'Reports' &&
            (!reports.length ? (
              <p className="py-5">No open reports.</p>
            ) : (
              reports.map((r) => (
                <article key={r.id} className="py-3 border-b border-border">
                  <strong>
                    {jobs.find((j) => j.jobId === r.jobId)?.fileName} · {r.partId} · bar{' '}
                    {r.bar}
                  </strong>
                  <p>{r.text}</p>
                  <button
                    className="text-brand-700 py-3"
                    onClick={() =>
                      void run(async () =>
                        setReports(await api<Correction[]>('/api/reports/' + r.id, 'DELETE'))
                      )
                    }
                  >
                    Mark resolved
                  </button>
                </article>
              ))
            ))}
          {tab === 'Offline' &&
            copies
              .filter((c) => matches(c.fileName))
              .map((c) => (
                <div key={c.jobId} className="flex items-center justify-between">
                  <button
                    className="py-4"
                    onClick={() =>
                      void run(async () => {
                        const result = await downloaded(c.jobId)
                        if (result) {
                          loadCopy(result)
                          close()
                        }
                      })
                    }
                  >
                    {c.fileName}
                  </button>
                  <button
                    className="p-3 text-brand-700"
                    onClick={() =>
                      void run(async () => {
                        await removeDownload(c.jobId)
                        setCopies(await downloads())
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
          {tab !== 'Singers' &&
            current &&
            !portable.length &&
            window.isSecureContext &&
            current.job.edition && (
              <button
                className="mt-4 text-sm text-brand-700 py-3"
                onClick={() =>
                  void run(async () => {
                    await downloadScore(current)
                    setCopies(await downloads())
                    setTab('Offline')
                  })
                }
              >
                Save {songName(current.job)} for offline practice
              </button>
            )}
        </fieldset>
      </div>
    </dialog>
  )
}
