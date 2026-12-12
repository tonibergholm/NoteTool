import { localFetch } from '../paths'
import {
  applyPatches,
  extractMusicXmlFromBuffer,
  generateId,
  parseMusicXml,
  type EditPatch,
  type NewEditPatch,
  type SampleSummary,
  type ScoreJobRecord,
  type ScoreResultPayload
} from '@notetool/shared'

export interface HealthStatus {
  ok: boolean
  omr: {
    available: boolean
    engine: string
    reason?: string
  }
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string }
    return data.error || data.message || fallback
  } catch {
    return fallback
  }
}

export async function fetchHealth(): Promise<HealthStatus> {
  const res = await localFetch('/api/health')
  if (!res.ok) {
    throw new Error('Backend API unreachable.')
  }
  return (await res.json()) as HealthStatus
}

export async function fetchSamples(): Promise<SampleSummary[]> {
  const res = await localFetch('/api/samples')
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to fetch sample scores.'))
  }
  const data = (await res.json()) as { samples: SampleSummary[] }
  return data.samples
}

export async function fetchSavedJobs(): Promise<ScoreJobRecord[]> {
  const res = await localFetch('/api/jobs')
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to fetch saved scores.'))
  }
  const data = (await res.json()) as { jobs: ScoreJobRecord[] }
  return data.jobs
}

export async function openSampleSession(sampleId: string): Promise<ScoreResultPayload> {
  const res = await localFetch(`/api/samples/${encodeURIComponent(sampleId)}/open`, {
    method: 'POST'
  })
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to open sample score.'))
  }
  return (await res.json()) as ScoreResultPayload
}

export async function importMusicXmlFile(
  file: File,
  allowLocal = true
): Promise<ScoreResultPayload> {
  try {
    const form = new FormData()
    form.append('file', file)
    const res = await localFetch('/api/import', {
      method: 'POST',
      body: form
    })
    if (!res.ok) {
      throw new Error(await readErrorMessage(res, 'MusicXML import failed.'))
    }
    return (await res.json()) as ScoreResultPayload
  } catch (err) {
    // Allow client-side fallback if backend is offline
    if (allowLocal && err instanceof TypeError) {
      return parseLocalMusicXmlFile(file)
    }
    throw err
  }
}

export async function parseLocalMusicXmlFile(file: File): Promise<ScoreResultPayload> {
  const buf = await file.arrayBuffer()
  const xmlText = await extractMusicXmlFromBuffer(buf, file.name)
  const { annotatedXml, score } = parseMusicXml(xmlText)
  const now = new Date().toISOString()
  return {
    job: {
      jobId: `local-${generateId('score')}`,
      sourceType: 'musicxml',
      fileName: file.name,
      status: 'done',
      progress: 100,
      stageLabel: 'Loaded locally in browser',
      createdAt: now,
      updatedAt: now,
      diagnostics: {
        engine: 'browser-local',
        preprocessed: false,
        removeHighlighter: false,
        warnings: ['Loaded offline in browser; patches apply locally until exported.'],
        logs: [`Opened ${file.name} locally.`]
      },
      patchCount: 0
    },
    musicXml: annotatedXml,
    score,
    patches: []
  }
}

export async function uploadPdfForOmr(
  file: File | File[],
  options: { removeHighlighter: boolean; pageRange: string; language?: string; title?: string }
): Promise<{ jobId: string; status: string }> {
  const form = new FormData()
  form.append('removeHighlighter', String(options.removeHighlighter))
  form.append('pageRange', options.pageRange)
  form.append('language', options.language || 'eng')
  if (Array.isArray(file)) {
    form.append('title', options.title || 'Photo score')
    for (const page of file) form.append('page', page)
  } else form.append('file', file)

  const res = await localFetch('/api/upload', {
    method: 'POST',
    body: form
  })
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'PDF upload failed.'))
  }
  return (await res.json()) as { jobId: string; status: string }
}

export async function fetchJobStatus(jobId: string): Promise<ScoreJobRecord> {
  const res = await localFetch(`/api/jobs/${encodeURIComponent(jobId)}`)
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to fetch job status.'))
  }
  return (await res.json()) as ScoreJobRecord
}

export async function fetchJobResult(jobId: string): Promise<ScoreResultPayload> {
  const res = await localFetch(`/api/jobs/${encodeURIComponent(jobId)}/result`)
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to fetch extraction result.'))
  }
  return (await res.json()) as ScoreResultPayload
}

export async function submitPatch(
  currentPayload: ScoreResultPayload,
  baseLocalXml: string | null,
  patchInput: NewEditPatch
): Promise<ScoreResultPayload> {
  const patch: EditPatch = {
    ...(patchInput as EditPatch),
    id: generateId('patch'),
    createdAt: new Date().toISOString()
  }

  if (currentPayload.job.jobId.startsWith('local-') && baseLocalXml) {
    const nextPatches = [...currentPayload.patches, patch]
    const applied = applyPatches(baseLocalXml, nextPatches)
    if (!applied.ok) {
      throw new Error(applied.error)
    }
    return {
      job: {
        ...currentPayload.job,
        patchCount: nextPatches.length,
        updatedAt: new Date().toISOString()
      },
      musicXml: applied.xml,
      score: applied.score,
      patches: nextPatches
    }
  }

  const res = await localFetch(
    `/api/jobs/${encodeURIComponent(currentPayload.job.jobId)}/patch`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'If-Match': currentPayload.revision ?? ''
      },
      body: JSON.stringify(patch)
    }
  )
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Patch was rejected.'))
  }
  return (await res.json()) as ScoreResultPayload
}

export async function undoLastPatch(
  currentPayload: ScoreResultPayload,
  baseLocalXml: string | null
): Promise<ScoreResultPayload> {
  if (currentPayload.job.jobId.startsWith('local-') && baseLocalXml) {
    const nextPatches = currentPayload.patches.slice(
      0,
      Math.max(0, currentPayload.patches.length - 1)
    )
    const applied = applyPatches(baseLocalXml, nextPatches)
    if (!applied.ok) {
      throw new Error(applied.error)
    }
    return {
      job: {
        ...currentPayload.job,
        patchCount: nextPatches.length,
        updatedAt: new Date().toISOString()
      },
      musicXml: applied.xml,
      score: applied.score,
      patches: nextPatches
    }
  }

  const res = await localFetch(
    `/api/jobs/${encodeURIComponent(currentPayload.job.jobId)}/patches/last`,
    { method: 'DELETE', headers: { 'If-Match': currentPayload.revision ?? '' } }
  )
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to undo last patch.'))
  }
  return (await res.json()) as ScoreResultPayload
}
