import type { SampleSummary, ScoreJobRecord, ScoreResultPayload } from '@notetool/shared'
import { Activity, Download, FileUp, Music2, Pencil, Sparkles } from 'lucide-react'

interface TopBarProps {
  reviewCount: number
  payload: ScoreResultPayload | null
  samples: SampleSummary[]
  savedJobs: ScoreJobRecord[]
  activeSampleId: string | null
  editMode: boolean
  omrAvailable: boolean
  onSelectSample: (sampleId: string) => void
  onOpenSavedJob: (jobId: string) => void
  onOpenUpload: () => void
  onToggleEditMode: () => void
  onToggleDiagnostics: () => void
  onExportMusicXml: () => void
}

export function TopBar({
  reviewCount,
  payload,
  samples,
  savedJobs,
  activeSampleId,
  editMode,
  omrAvailable,
  onSelectSample,
  onOpenSavedJob,
  onOpenUpload,
  onToggleEditMode,
  onToggleDiagnostics,
  onExportMusicXml
}: TopBarProps) {
  const warningCount = reviewCount + (payload?.job.diagnostics.warnings.length ?? 0)
  const patchCount = payload?.patches.length ?? 0
  const doneSavedJobs = savedJobs.filter((j) => j.status === 'done')

  const sourceBadge = !payload
    ? null
    : payload.job.sourceType === 'sample'
      ? `${payload.score.stats.measureCount}-bar Sample`
      : payload.job.sourceType === 'pdf'
        ? 'PDF Scan'
        : 'MusicXML'

  const selectorValue = activeSampleId
    ? `sample:${activeSampleId}`
    : payload && doneSavedJobs.some((j) => j.jobId === payload.job.jobId)
      ? `job:${payload.job.jobId}`
      : ''

  return (
    <header className="bg-surface border-b border-border px-3 sm:px-5 py-2.5 shrink-0">
      <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
        {/* Brand + Score title */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-brand-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Music2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-ink tracking-tight text-base sm:text-lg truncate">
                {payload ? payload.score.title : 'Choir Noter'}
              </span>
              {sourceBadge && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border shrink-0 ${
                    payload?.job.sourceType === 'sample'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-brand-50 text-brand-700 border-brand-100'
                  }`}
                >
                  {sourceBadge}
                </span>
              )}
              {patchCount > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-mypart-100 text-mypart-700 border border-mypart-300 shrink-0">
                  {patchCount} edit{patchCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <p className="text-xs text-muted truncate">
              {payload
                ? `${payload.score.stats.partCount} voice parts • ${payload.score.stats.measureCount} bars • ${payload.score.defaultTempoBpm} BPM${
                    payload.job.diagnostics.pageCount
                      ? ` • ${payload.job.diagnostics.processedPages ?? 'all'} of ${payload.job.diagnostics.pageCount} pages`
                      : ''
                  }`
                : 'Scan choir PDFs or import MusicXML to practice your part'}
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {(samples.length > 0 || doneSavedJobs.length > 0) && (
            <div className="hidden md:flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-muted" />
              <select
                aria-label="Switch active score"
                value={selectorValue}
                onChange={(e) => {
                  const val = e.target.value
                  if (val.startsWith('job:')) {
                    onOpenSavedJob(val.slice(4))
                  } else if (val.startsWith('sample:')) {
                    onSelectSample(val.slice(7))
                  }
                }}
                className="min-h-[44px] max-w-[230px] rounded-lg border border-border bg-paper px-3 text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="" disabled>
                  Switch score...
                </option>
                {doneSavedJobs.length > 0 && (
                  <optgroup label="Saved Scores">
                    {doneSavedJobs.map((j) => (
                      <option key={j.jobId} value={`job:${j.jobId}`}>
                        {j.fileName}
                      </option>
                    ))}
                  </optgroup>
                )}
                {samples.length > 0 && (
                  <optgroup label="Practice Samples">
                    {samples.map((s) => (
                      <option key={s.id} value={`sample:${s.id}`}>
                        {s.title} ({s.measureCount} bars)
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenUpload}
            className="min-h-[44px] px-3.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-colors"
          >
            <FileUp className="h-4 w-4" />
            <span>Add song</span>
            <span
              className={`hidden sm:inline-block h-2 w-2 rounded-full ${
                omrAvailable ? 'bg-emerald-300' : 'bg-amber-300'
              }`}
              title={omrAvailable ? 'Docker OMR ready' : 'Docker OMR offline'}
            />
          </button>

          <button
            type="button"
            onClick={onToggleEditMode}
            disabled={!payload}
            aria-pressed={editMode}
            className={`min-h-[44px] px-3.5 rounded-lg border text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
              editMode
                ? 'bg-mypart-500 border-mypart-500 text-white shadow-sm'
                : 'bg-surface border-border text-ink hover:bg-paper'
            }`}
          >
            <Pencil className="h-4 w-4" />
            <span>{editMode ? 'Editing Notes' : 'Edit Mode'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDiagnostics}
            disabled={!payload}
            className="min-h-[44px] px-3 rounded-lg border border-border bg-surface hover:bg-paper text-sm font-medium text-ink inline-flex items-center gap-1.5 disabled:opacity-40"
            aria-label={`Score diagnostics, ${reviewCount} bars to review`}
            title="Review pitch, timing and recognition warnings"
          >
            <Activity className="h-4 w-4 text-muted" />
            <span className="hidden sm:inline">{reviewCount ? 'Review' : 'Diagnostics'}</span>
            {warningCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                {warningCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onExportMusicXml}
            disabled={!payload}
            className="min-h-[44px] px-3 rounded-lg border border-border bg-surface hover:bg-paper text-sm font-medium text-ink inline-flex items-center gap-1.5 disabled:opacity-40"
            title="Export MusicXML for MuseScore Studio"
          >
            <Download className="h-4 w-4 text-muted" />
            <span className="hidden lg:inline">Export MusicXML</span>
          </button>
        </div>
      </div>
    </header>
  )
}
