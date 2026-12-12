import { lyricLanguages, type LyricLanguage } from '@notetool/shared'
import { PhotoPages, paperPhoto, type PhotoPage } from './PhotoPages'
import { localFetch } from '../paths'
import { useEffect, useState } from 'react'
import type { SampleSummary, ScoreJobRecord, ScoreResultPayload } from '@notetool/shared'
import {
  downloadScore,
  downloaded,
  downloads,
  removeDownload,
  type Download
} from '../offline'
import {
  AlertCircle,
  CheckCircle2,
  FileMusic,
  FileText,
  Loader2,
  Upload,
  X
} from 'lucide-react'
import {
  fetchJobResult,
  fetchJobStatus,
  importMusicXmlFile,
  uploadPdfForOmr
} from '../api/client'

interface UploadModalProps {
  showSongs: () => void
  current: ScoreResultPayload | null
  offline: boolean
  onOpenCopy: (result: ScoreResultPayload) => void
  isOpen: boolean
  omrAvailable: boolean
  omrReason?: string
  samples: SampleSummary[]
  savedJobs: ScoreJobRecord[]
  onClose: () => void
  onScoreLoaded: (payload: ScoreResultPayload, sampleId?: string) => void
  onSelectSample: (sampleId: string) => Promise<void>
  onOpenSavedJob: (jobId: string) => Promise<void>
}

export function UploadModal({
  current,
  showSongs,
  offline,
  onOpenCopy,
  isOpen,
  omrAvailable,
  omrReason,
  samples,
  savedJobs,
  onClose,
  onScoreLoaded,
  onSelectSample,
  onOpenSavedJob
}: UploadModalProps) {
  const [copies, setCopies] = useState<Download[]>([])
  const [activeTab, setActiveTab] = useState<'pdf' | 'musicxml'>('pdf')
  const [removeHighlighter, setRemoveHighlighter] = useState(true)
  const [pagePreset, setPagePreset] = useState<'all' | '1' | '1-2' | 'custom'>('all')
  const [customRange, setCustomRange] = useState('1-4')
  const [pages, setPages] = useState<PhotoPage[]>([])
  const [language, setLanguage] = useState<LyricLanguage>('eng')
  const [title, setTitle] = useState('')
  const [limits, setLimits] = useState({ pages: 20, megabytes: 50 })
  useEffect(() => {
    if (isOpen) {
      setPages([])
      setTitle('')
      setSelectedPdf(null)
      void localFetch('/api/limits')
        .then((r) => r.json())
        .then(setLimits)
        .catch(() => {})
    }
  }, [isOpen])
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [jobState, setJobState] = useState<ScoreJobRecord | null>(null)

  useEffect(() => {
    if (isOpen) {
      setActiveTab('pdf')
      void downloads()
        .then(setCopies)
        .catch(() => setCopies([]))
    } else {
      setError(null)
      setJobState(null)
      setBusy(false)
    }
  }, [isOpen])

  const [batch, setBatch] = useState('')
  useEffect(() => {
    if (!isOpen) setBatch('')
  }, [isOpen])
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!selectedPdf || !isOpen) return
    const url = URL.createObjectURL(selectedPdf)
    setPreview(url)
    return () => {
      URL.revokeObjectURL(url)
      setPreview('')
    }
  }, [selectedPdf, isOpen])
  if (!isOpen) return null

  const manageCopy = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      setCopies(await downloads())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Device storage unavailable.')
    } finally {
      setBusy(false)
    }
  }

  const effectivePageRange = pagePreset === 'custom' ? customRange.trim() || 'all' : pagePreset

  const poll = async (jobId: string) => {
    // Poll job status until done or failed
    let finished = false
    while (!finished) {
      const status = await fetchJobStatus(jobId)
      setJobState(status)
      if (status.status === 'done') {
        const result = await fetchJobResult(jobId)
        onScoreLoaded(result)
        onClose()
        finished = true
      } else if (status.status === 'failed') {
        setError(status.error || 'OMR extraction failed.')
        finished = true
      } else {
        await new Promise((r) => setTimeout(r, 1200))
      }
    }
  }
  const controlScan = async (id: string, action: 'retry' | 'cancel') => {
    setError(null)
    try {
      const res = await localFetch('/api/jobs/' + id + '/' + action, { method: 'POST' })
      if (!res.ok) throw Error((await res.json()).error)
      if (action === 'retry') {
        setActiveTab('pdf')
        setBusy(true)
        await poll(id)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      if (action === 'retry') setBusy(false)
    }
  }
  const handleStartPdfOmr = async () => {
    if (!selectedPdf && !pages.length) {
      setError('Please choose a PDF or photos first.')
      return
    }

    setBusy(true)
    setError(null)
    setJobState(null)

    try {
      const images: File[] = []
      for (const page of pages) images.push(await paperPhoto(page))
      const { jobId } = await uploadPdfForOmr(selectedPdf ?? images, {
        language,
        title,
        removeHighlighter,
        pageRange: effectivePageRange
      })

      await poll(jobId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF OMR upload failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleMusicXmlSelect = async (files: File[]) => {
    if (!files.length) return
    setBusy(true)
    setError(null)
    const failures: string[] = []
    let count = 0
    try {
      for (const file of files) {
        setBatch(
          'Importing ' +
            (count + failures.length + 1) +
            ' of ' +
            files.length +
            ' · ' +
            file.name
        )
        try {
          const payload = await importMusicXmlFile(file, files.length === 1)
          count++
          if (files.length === 1) {
            onScoreLoaded(payload)
            onClose()
            return
          }
        } catch (e) {
          failures.push(file.name + ' · ' + (e as Error).message)
        }
      }
      setBatch(count + ' of ' + files.length + ' scores saved to Drafts.')
      if (failures.length) setError(failures.join('\n'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h2 className="text-lg font-bold text-ink">Add song</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-11 w-11 rounded-lg hover:bg-paper inline-flex items-center justify-center text-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 border-b border-border bg-paper/60">
          <button
            type="button"
            onClick={() => {
              setActiveTab('pdf')
              setError(null)
            }}
            className={`min-h-[48px] text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === 'pdf'
                ? 'border-brand-600 text-brand-700 bg-surface'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>PDF or photos</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('musicxml')
              setError(null)
            }}
            className={`min-h-[48px] text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === 'musicxml'
                ? 'border-brand-600 text-brand-700 bg-surface'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <FileMusic className="h-4 w-4" />
            <span>Import MusicXML</span>
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800 flex items-start gap-2">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <div className="whitespace-pre-wrap">{error}</div>
            </div>
          )}

          {activeTab === 'musicxml' && (
            <section className="space-y-2">
              {!offline &&
                current &&
                current.job.sourceType !== 'sample' &&
                !current.job.jobId.startsWith('local-') && (
                  <button
                    disabled={busy}
                    onClick={() => void manageCopy(() => downloadScore(current))}
                    className="bg-brand-600 text-white rounded-xl text-sm font-semibold w-full min-h-[46px] disabled:opacity-50"
                  >
                    {copies.some((c) => c.jobId === current.job.jobId)
                      ? 'Update offline copy'
                      : 'Save for offline practice'}{' '}
                    · {current.job.fileName}
                  </button>
                )}
              {copies.length > 0 && (
                <h3 className="text-sm font-bold pt-2">Offline copies · read only</h3>
              )}
              {copies.map((c) => (
                <div
                  key={c.jobId}
                  className="flex items-center rounded-xl border border-border"
                >
                  <button
                    disabled={busy}
                    className="flex-1 min-w-0 p-3 text-left text-sm font-semibold truncate"
                    onClick={() =>
                      void manageCopy(async () => {
                        const result = await downloaded(c.jobId)
                        if (!result)
                          throw new Error(
                            'Offline copy unavailable. Download again when connected.'
                          )
                        onOpenCopy(result)
                        onClose()
                      })
                    }
                  >
                    {c.fileName}
                    <span className="block text-xs text-muted">
                      Revision from {new Date(c.updatedAt).toLocaleString()}
                    </span>
                  </button>
                  <button
                    disabled={busy}
                    className="p-3 text-sm text-brand-700"
                    aria-label={`Remove offline copy of ${c.fileName}`}
                    onClick={() => void manageCopy(() => removeDownload(c.jobId))}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </section>
          )}
          {activeTab === 'pdf' ? (
            <div className="space-y-4">
              {!omrAvailable && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  <strong>Docker OMR worker unavailable:</strong>{' '}
                  {omrReason ||
                    'Start Docker Desktop and run "npm run omr:build" to scan PDFs. You can still open MusicXML/.mxl files or practice samples.'}
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  One PDF or up to {limits.pages} photos · {limits.megabytes} MiB total
                </label>
                <label className="flex flex-col items-center justify-center border-2 border-dashed border-border hover:border-brand-500 rounded-xl p-6 cursor-pointer bg-paper/50 transition-colors">
                  <Upload className="h-7 w-7 text-brand-600 mb-2" />
                  <span className="text-sm font-semibold text-ink text-center">
                    {selectedPdf
                      ? `${selectedPdf.name} (${(selectedPdf.size / (1024 * 1024)).toFixed(1)} MB)`
                      : pages.length
                        ? 'Add more photos'
                        : 'Choose PDF or photos'}
                  </span>
                  <span className="text-xs text-muted mt-1">
                    Supports smartphone scans and highlighted choir parts
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="application/pdf,.pdf,image/*"
                    disabled={busy}
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? [])
                      e.target.value = ''
                      if (!files.length) return
                      setError(null)
                      if (files.length === 1 && /\.pdf$/i.test(files[0].name)) {
                        setSelectedPdf(files[0])
                        setPages([])
                        return
                      }
                      if (files.some((f) => !f.type.startsWith('image/')))
                        return setError('Choose one PDF or a set of photos.')
                      if (files.length + pages.length > limits.pages)
                        return setError('Choose up to ' + limits.pages + ' photos.')
                      if (!pages.length) setTitle(files[0].name.replace(/\.[^.]+$/, ''))
                      setSelectedPdf(null)
                      setPages([...pages, ...files.map((file) => ({ file, turns: 0 }))])
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {!!pages.length && (
                <>
                  <PhotoPages pages={pages} change={setPages} disabled={busy} />
                  <label className="block text-sm">
                    Song title
                    <input
                      className="field"
                      value={title}
                      disabled={busy}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </label>
                </>
              )}
              <label className="block text-sm">
                Lyric language
                <select
                  className="field"
                  disabled={busy}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as LyricLanguage)}
                >
                  {Object.entries(lyricLanguages).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-start gap-3 p-3 rounded-xl border border-border bg-paper/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeHighlighter}
                  onChange={(e) => setRemoveHighlighter(e.target.checked)}
                  disabled={busy}
                  className="mt-1 h-5 w-5 rounded border-border text-brand-600"
                />
                <div>
                  <div className="text-sm font-semibold text-ink">
                    Remove yellow / warm highlighter before OMR
                  </div>
                  <div className="text-xs text-muted">
                    Uses red-channel filtering at 300 DPI so highlighted staves (like Alto 2 in
                    yellow marker) remain readable.
                  </div>
                </div>
              </label>

              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-ink">Pages to Process</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'all', label: 'All pages' },
                      { id: '1', label: 'Page 1 only' },
                      { id: '1-2', label: 'Pages 1–2' },
                      { id: 'custom', label: 'Custom' }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busy}
                      onClick={() => setPagePreset(opt.id)}
                      className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                        pagePreset === opt.id
                          ? 'bg-brand-600 border-brand-600 text-white'
                          : 'bg-surface border-border text-ink hover:bg-paper'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted">Try one page first to check recognition.</p>
                {pagePreset === 'custom' && (
                  <input
                    type="text"
                    value={customRange}
                    onChange={(e) => setCustomRange(e.target.value)}
                    placeholder="e.g. 1-4 or 2,5-6"
                    className="mt-2 w-full min-h-[44px] rounded-xl border border-border bg-paper px-3 text-sm"
                  />
                )}
              </div>

              {preview && !busy && (
                <details>
                  <summary className="py-3 cursor-pointer">
                    Preview original · pages {effectivePageRange} · highlighter removal{' '}
                    {removeHighlighter ? 'on' : 'off'}
                  </summary>
                  <iframe
                    className="w-full h-72"
                    title="Original PDF"
                    src={preview + '#page=' + (Number.parseInt(effectivePageRange) || 1)}
                  />
                </details>
              )}
              {jobState && busy && (
                <button
                  className="text-red-700 py-3"
                  onClick={() => void controlScan(jobState.jobId, 'cancel')}
                >
                  Cancel scan
                </button>
              )}
              {jobState && (
                <div className="rounded-xl border border-border bg-paper p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      {jobState.status === 'done' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                      )}
                      {jobState.stageLabel}
                    </span>
                    <span>{jobState.progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-border overflow-hidden">
                    <div
                      className="h-full bg-brand-600 transition-all duration-300"
                      style={{ width: `${jobState.progress}%` }}
                    />
                  </div>
                  {jobState.diagnostics.logs.length > 0 && (
                    <pre className="text-[11px] font-mono text-muted max-h-28 overflow-y-auto bg-surface p-2 rounded border border-border">
                      {jobState.diagnostics.logs.slice(-8).join('\n')}
                    </pre>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={busy || (!selectedPdf && !pages.length)}
                onClick={() => void handleStartPdfOmr()}
                className="min-h-[48px] w-full rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{busy ? 'Processing…' : 'Scan score'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  Import MusicXML or Compressed .mxl (e.g. from MuseScore Studio)
                </label>
                <label className="flex flex-col items-center justify-center border-2 border-dashed border-border hover:border-brand-500 rounded-xl p-6 cursor-pointer bg-paper/50 transition-colors">
                  <FileMusic className="h-7 w-7 text-brand-600 mb-2" />
                  <span className="text-sm font-semibold text-ink">
                    Choose one or more .musicxml, .xml or .mxl files
                  </span>
                  <span className="text-xs text-muted mt-1">
                    Choose a file exported from your notation editor
                  </span>
                  <input
                    type="file"
                    accept=".musicxml,.xml,.mxl,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml"
                    disabled={busy}
                    multiple
                    onChange={(e) => {
                      void handleMusicXmlSelect(Array.from(e.target.files ?? []))
                      e.target.value = ''
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {batch && (
                <p role="status" className="text-sm">
                  {batch}{' '}
                  {!busy && (
                    <button
                      className="p-3 text-brand-700 font-semibold"
                      onClick={() => {
                        onClose()
                        showSongs()
                      }}
                    >
                      View songs
                    </button>
                  )}
                </p>
              )}
              {savedJobs
                .filter((j) => j.sourceType === 'pdf' && j.status !== 'done')
                .map((j) => (
                  <div key={j.jobId} className="bg-paper rounded-xl p-3 text-sm">
                    <strong>{j.fileName}</strong> · {j.stageLabel}
                    <button
                      disabled={busy}
                      className="block text-brand-700 py-3"
                      onClick={() =>
                        void controlScan(j.jobId, j.status === 'failed' ? 'retry' : 'cancel')
                      }
                    >
                      {j.status === 'failed' ? 'Retry scan' : 'Cancel scan'}
                    </button>
                  </div>
                ))}
              {samples.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Built-in Short Practice Samples
                  </div>
                  <div className="space-y-2">
                    {samples.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setBusy(true)
                          void onSelectSample(s.id).finally(() => {
                            setBusy(false)
                            onClose()
                          })
                        }}
                        className="w-full text-left p-3.5 rounded-xl border border-border bg-paper/60 hover:bg-mypart-50 hover:border-mypart-300 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-ink">{s.title}</span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                            {s.measureCount}-bar Sample
                          </span>
                        </div>
                        <div className="text-xs text-muted mt-0.5">{s.subtitle}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
