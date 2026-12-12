import { localFetch } from './paths'
import type { ScoreResultPayload } from '@notetool/shared'
import type { Passage } from './practice'

const embedded = document.getElementById('choir-edition')
export const portable: ScoreResultPayload[] = embedded
  ? JSON.parse(embedded.textContent || '[]')
  : []

export async function makeEdition(
  source: ScoreResultPayload,
  title: string,
  instruction: string,
  partId: string,
  passages: Passage[],
  previousId?: string
) {
  const res = await localFetch(
    '/api/jobs/' + encodeURIComponent(source.job.jobId) + '/edition',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': source.revision ?? '' },
      body: JSON.stringify({
        title,
        instruction,
        partId,
        passages,
        previousId,
        reviewed: true
      })
    }
  )
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? 'Could not save this edition.')
  return data as ScoreResultPayload
}

// Each rehearsal book includes only the selected editions and the built player.
export async function exportBook(pieces: ScoreResultPayload[]) {
  if (!pieces.length || pieces.some((p) => !p.job.edition))
    throw new Error('Choose a rehearsal edition first.')
  const script = document.querySelector<HTMLScriptElement>(
    'script[type="module"][src*="/assets/"]'
  )
  const style = document.querySelector<HTMLLinkElement>(
    'link[rel="stylesheet"][href*="/assets/"]'
  )
  if (!script || !style)
    throw new Error('Use the production build to export a rehearsal book.')
  const get = async (url: string) => {
    const result = await fetch(url)
    if (!result.ok) throw new Error('Reload the application and try again.')
    return result.text()
  }
  const [js, css] = await Promise.all([get(script.src), get(style.href)])
  const data = JSON.stringify(
    pieces.map((p) => ({
      musicXml: p.musicXml,
      score: p.score,
      patches: [],
      job: {
        ...p.job,
        edition: { ...p.job.edition, sourceId: '', seriesId: undefined },
        diagnostics: { ...p.job.diagnostics, logs: [] }
      }
    }))
  ).replace(/</g, '\\u003c')
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:"><title>Choir Noter · Rehearsal book</title><style>${css}</style></head><body><div id="root"></div><script type="application/json" id="choir-edition">${data}</script><script type="module">${js.replace(/<\/script/gi, '<\\/script').replace(/\/\/# sourceMappingURL=.*/g, '')}
</script></body></html>`
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  a.download = 'Choir rehearsal.html'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
