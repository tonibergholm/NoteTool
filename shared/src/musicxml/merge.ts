import type { Document as XmlDocument, Element as XmlElement } from '@xmldom/xmldom'
import {
  getChildElements,
  getChildNumber,
  getFirstChildElement,
  parseXmlDom,
  serializeXmlDom,
  setOrCreateChildText
} from './xml-helpers.js'

function cloneElementIntoDoc(targetDoc: XmlDocument, sourceEl: XmlElement): XmlElement {
  if (typeof targetDoc.importNode === 'function') {
    return targetDoc.importNode(sourceEl, true) as XmlElement
  }
  const copy = targetDoc.createElement(sourceEl.tagName)
  const attrs = sourceEl.attributes
  for (let i = 0; attrs && i < attrs.length; i += 1) {
    const attr = attrs.item(i)
    if (attr) copy.setAttribute(attr.name, attr.value)
  }
  const children = sourceEl.childNodes
  for (let i = 0; children && i < children.length; i += 1) {
    const child = children.item(i)
    if (!child) continue
    if (child.nodeType === 1) {
      copy.appendChild(cloneElementIntoDoc(targetDoc, child as XmlElement))
    } else if (child.nodeType === 3 || child.nodeType === 4) {
      copy.appendChild(targetDoc.createTextNode(child.nodeValue ?? ''))
    }
  }
  return copy
}

function buildRestPaddingMeasure(
  doc: XmlDocument,
  measureNumber: number,
  referenceMeasure: XmlElement | undefined
): XmlElement {
  const mEl = doc.createElement('measure')
  mEl.setAttribute('number', String(measureNumber))

  let divisions = 2
  let beats = 4
  let beatType = 4

  if (referenceMeasure) {
    const attrs = getFirstChildElement(referenceMeasure, 'attributes')
    if (attrs) {
      divisions = getChildNumber(attrs, 'divisions') ?? divisions
      const timeEl = getFirstChildElement(attrs, 'time')
      if (timeEl) {
        beats = getChildNumber(timeEl, 'beats') ?? beats
        beatType = getChildNumber(timeEl, 'beat-type') ?? beatType
      }
      const copiedAttrs = cloneElementIntoDoc(doc, attrs)
      // Remove clef from cloned padding attributes so it doesn't override target part's clef
      const clefs = getChildElements(copiedAttrs, 'clef')
      for (let i = 0; i < clefs.length; i += 1) {
        copiedAttrs.removeChild(clefs[i])
      }
      mEl.appendChild(copiedAttrs)
    }
  }

  const durXml = Math.max(1, Math.round(beats * (4 / beatType) * divisions))
  const noteEl = doc.createElement('note')
  const restEl = doc.createElement('rest')
  restEl.setAttribute('measure', 'yes')
  noteEl.appendChild(restEl)
  setOrCreateChildText(doc, noteEl, 'duration', String(durXml))
  setOrCreateChildText(doc, noteEl, 'voice', '1')
  mEl.appendChild(noteEl)
  return mEl
}

/**
 * Merges multiple sequential MusicXML <score-partwise> documents (e.g. when Audiveris
 * splits a multi-page book into separate movement `.mxl` files) into one continuous score.
 */
export function mergeMusicXmlDocuments(xmlDocs: string[]): {
  xml: string
  warnings: string[]
} {
  if (xmlDocs.length === 0) {
    throw new Error('Cannot merge empty MusicXML document list.')
  }
  if (xmlDocs.length === 1) {
    return { xml: xmlDocs[0], warnings: [] }
  }

  const baseDoc = parseXmlDom(xmlDocs[0])
  const baseRoot = baseDoc.documentElement!
  const baseParts = getChildElements(baseRoot, 'part')
  if (baseParts.length === 0) {
    throw new Error('Base MusicXML document contains no <part> elements.')
  }

  let runningMeasureOffset = getChildElements(baseParts[0], 'measure').length
  const warnings: string[] = []

  for (let dIdx = 1; dIdx < xmlDocs.length; dIdx += 1) {
    const nextDoc = parseXmlDom(xmlDocs[dIdx])
    const nextParts = getChildElements(nextDoc.documentElement!, 'part')
    if (nextParts.length === 0) continue

    const nextMeasuresCount = getChildElements(nextParts[0], 'measure').length
    if (nextParts.length !== baseParts.length) {
      warnings.push(
        `Section ${dIdx + 1} detected ${nextParts.length} voice staves (expected ${baseParts.length}); matched by part order.`
      )
    }

    // Keep previously unseen staves, with explicit rests for sections before their entrance.
    if (nextParts.length > baseParts.length) {
      const list = getFirstChildElement(baseRoot, 'part-list')!
      const refs = getChildElements(baseParts[0], 'measure')
      for (let i = baseParts.length; i < nextParts.length; i++) {
        const part = baseDoc.createElement('part')
        const id = 'extra-' + dIdx + '-' + i
        part.setAttribute('id', id)
        const label = baseDoc.createElement('score-part')
        label.setAttribute('id', id)
        setOrCreateChildText(baseDoc, label, 'part-name', 'Check staff ' + (i + 1))
        list.appendChild(label)
        refs.forEach((m, k) => part.appendChild(buildRestPaddingMeasure(baseDoc, k + 1, m)))
        baseRoot.appendChild(part)
        baseParts.push(part)
      }
    }
    const commonCount = Math.min(baseParts.length, nextParts.length)
    for (let pIdx = 0; pIdx < commonCount; pIdx += 1) {
      const nextMeasures = getChildElements(nextParts[pIdx], 'measure')
      for (let mIdx = 0; mIdx < nextMeasures.length; mIdx += 1) {
        const imported = cloneElementIntoDoc(baseDoc, nextMeasures[mIdx])
        imported.setAttribute('number', String(runningMeasureOffset + mIdx + 1))

        // Clear any note IDs from subsequent movements so parseMusicXml assigns fresh unique IDs
        const notes = getChildElements(imported, 'note')
        for (let nIdx = 0; nIdx < notes.length; nIdx += 1) {
          notes[nIdx].removeAttribute('id')
        }

        baseParts[pIdx].appendChild(imported)
      }
    }

    // Pad extra parts if a section detected fewer staves than base
    if (baseParts.length > nextParts.length) {
      const refMeasures = getChildElements(nextParts[0], 'measure')
      for (let pIdx = nextParts.length; pIdx < baseParts.length; pIdx += 1) {
        for (let mIdx = 0; mIdx < nextMeasuresCount; mIdx += 1) {
          const pad = buildRestPaddingMeasure(
            baseDoc,
            runningMeasureOffset + mIdx + 1,
            refMeasures[mIdx]
          )
          baseParts[pIdx].appendChild(pad)
        }
      }
    }

    runningMeasureOffset += nextMeasuresCount
  }

  return {
    xml: serializeXmlDom(baseDoc),
    warnings
  }
}
