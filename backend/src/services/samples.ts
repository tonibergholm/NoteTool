import fs from 'node:fs/promises'
import path from 'node:path'
import {
  parseMusicXml,
  type NormalizedScore,
  type SampleSummary
} from '@notetool/shared'

export interface LoadedSample {
  summary: SampleSummary
  annotatedXml: string
  score: NormalizedScore
  fileName: string
}

const SAMPLE_CATALOG: Array<{
  id: string
  fileName: string
  subtitle: string
}> = [
  {
    id: 'jingle-bells-excerpt',
    fileName: 'jingle-bells-excerpt.musicxml',
    subtitle: '8-part SSAATTBB • 4/4 ↔ 7/8 meter changes • Tenor 8vb • Ties'
  },
  {
    id: 'simple-satb-choral',
    fileName: 'simple-satb-choral.musicxml',
    subtitle: '4-part SATB warmup • 4/4 • 100 BPM'
  }
]

export async function listSamples(samplesDir: string): Promise<SampleSummary[]> {
  const results: SampleSummary[] = []
  for (let i = 0; i < SAMPLE_CATALOG.length; i += 1) {
    const item = SAMPLE_CATALOG[i]
    try {
      const loaded = await loadSampleById(samplesDir, item.id)
      if (loaded) results.push(loaded.summary)
    } catch {
      // Skip missing sample
    }
  }
  return results
}

export async function loadSampleById(
  samplesDir: string,
  sampleId: string
): Promise<LoadedSample | null> {
  const entry = SAMPLE_CATALOG.find((s) => s.id === sampleId)
  if (!entry) return null
  const filePath = path.join(samplesDir, entry.fileName)
  const rawXml = await fs.readFile(filePath, 'utf8')
  const { annotatedXml, score } = parseMusicXml(rawXml)
  return {
    summary: {
      id: entry.id,
      title: score.title,
      subtitle: entry.subtitle,
      partCount: score.stats.partCount,
      measureCount: score.stats.measureCount
    },
    annotatedXml,
    score,
    fileName: entry.fileName
  }
}
