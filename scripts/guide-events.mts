import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { buildPlaybackTimeline, parseMusicXml } from '@notetool/shared'
import { syllables } from '../frontend/src/audio/syllables.ts'
const [, , file, partId, speed = '0.75'] = process.argv
const xml = readFileSync(file)
const { score } = parseMusicXml(xml.toString('utf8'))
if (!partId) {
  console.log(JSON.stringify(score.parts.map((p) => p.id)))
  process.exit(0)
}
const part = score.parts.find((p) => p.id === partId)
if (!part) throw Error('Choose a part ID from ' + score.parts.map((p) => p.id).join(', '))
const tempoScale = Number(speed)
if (!(tempoScale >= 0.5 && tempoScale <= 2)) throw Error('Choose a speed from 0.5 to 2.')
const timeline = buildPlaybackTimeline(score, { tempoScale, countIn: false })
const words = syllables(score, 'eng')
const events = timeline.events
  .filter((e) => e.partId === partId)
  .map((e) => ({
    id: e.noteId,
    start: e.startSec,
    end: e.startSec + e.durationSec,
    midi: e.soundingMidi,
    phones: words.get(e.noteId) ?? 'A'
  }))
if (!events.length || events.some((e, i) => i > 0 && e.start < events[i - 1].end - 0.001))
  throw Error('Choose a single melodic line. Split chords and overlapping voices first.')
console.log(
  JSON.stringify({
    hash: createHash('sha256').update(xml).digest('hex'),
    duration: timeline.contentEndSec,
    partId,
    tempoScale,
    events
  })
)
