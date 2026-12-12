import type { Element } from '@xmldom/xmldom'
import {
  getChildElements,
  getFirstChildElement,
  getChildText,
  parseXmlDom,
  serializeXmlDom,
  setOrCreateChildText
} from './xml-helpers.js'

// Split only explicitly labelled voices on a single staff. Preserve the MusicXML
// cursor by replacing excluded attacks with forwards, leaving backups intact.
export function splitStaff(xml: string, partId: string) {
  const doc = parseXmlDom(xml)
  const root = doc.documentElement!
  const part = getChildElements(root, 'part').find((p) => p.getAttribute('id') === partId)
  const list = getFirstChildElement(root, 'part-list')
  const label =
    list && getChildElements(list, 'score-part').find((p) => p.getAttribute('id') === partId)
  if (!part || !list || !label) throw Error('Choose a staff with a part name.')
  const notes = getChildElements(part, 'measure').flatMap((m) => getChildElements(m, 'note'))
  const voices = Array.from(new Set(notes.map((n) => getChildText(n, 'voice'))))
  if (
    voices.length < 2 ||
    voices.length > 8 ||
    voices.includes(undefined) ||
    notes.some((n) => Number(getChildText(n, 'staff') ?? 1) !== 1)
  )
    throw Error('Use a notation editor for multiple staves or missing voice numbers.')
  const ids = new Set(getChildElements(root, 'part').map((p) => p.getAttribute('id')))
  voices.forEach((voice, i) => {
    let id = partId + '-voice-' + (i + 1)
    while (ids.has(id)) id += 'x'
    const copy = part.cloneNode(true) as Element
    copy.setAttribute('id', id)
    const meta = doc.createElement('score-part')
    meta.setAttribute('id', id)
    setOrCreateChildText(
      doc,
      meta,
      'part-name',
      (getChildText(label, 'part-name') || partId) + ' · ' + voice
    )
    setOrCreateChildText(
      doc,
      meta,
      'part-abbreviation',
      (getChildText(label, 'part-abbreviation') || partId) + '-' + voice
    )
    list.insertBefore(meta, label)
    for (const measure of getChildElements(copy, 'measure')) {
      for (const note of getChildElements(measure, 'note')) {
        if (getChildText(note, 'voice') === voice) {
          note.removeAttribute('id')
          for (const inst of getChildElements(note, 'instrument')) note.removeChild(inst)
          continue
        }
        const duration = getChildText(note, 'duration')
        if (
          duration &&
          !getFirstChildElement(note, 'chord') &&
          !getFirstChildElement(note, 'grace')
        ) {
          const forward = doc.createElement('forward')
          setOrCreateChildText(doc, forward, 'duration', duration)
          measure.insertBefore(forward, note)
        }
        measure.removeChild(note)
      }
    }
    root.insertBefore(copy, part)
  })
  root.removeChild(part)
  list.removeChild(label)
  return serializeXmlDom(doc)
}
