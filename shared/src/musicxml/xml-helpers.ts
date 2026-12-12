import {
  DOMParser,
  MIME_TYPE,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
  type Node as XmlNode
} from '@xmldom/xmldom'
import type { PitchStep } from '../types/score.js'

export const STEP_SEMITONES: Record<PitchStep, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11
}

export function parseXmlDom(rawXml: string): XmlDocument {
  const errors: string[] = []
  const parser = new DOMParser({
    onError: (level, message) => {
      if (level === 'fatalError') {
        errors.push(String(message))
      }
    }
  })

  const doc = parser.parseFromString(rawXml, MIME_TYPE.XML_APPLICATION)
  if (errors.length > 0 || !doc || !doc.documentElement) {
    throw new Error(
      `Invalid MusicXML document${errors.length > 0 ? `: ${errors[0]}` : ''}`
    )
  }

  const rootTag = doc.documentElement.tagName
  if (rootTag === 'score-timewise') {
    throw new Error(
      'MusicXML score-timewise format is not supported; please export as score-partwise (.musicxml or .mxl).'
    )
  }
  if (rootTag !== 'score-partwise') {
    throw new Error(
      `Expected <score-partwise> root element, found <${rootTag}>.`
    )
  }

  return doc
}

export function serializeXmlDom(doc: XmlDocument): string {
  return new XMLSerializer().serializeToString(doc)
}

export function getChildElements(parent: XmlNode, tagName?: string): XmlElement[] {
  const out: XmlElement[] = []
  const children = parent.childNodes
  if (!children) return out
  for (let i = 0; i < children.length; i += 1) {
    const node = children.item(i)
    if (node && node.nodeType === 1) {
      const el = node as XmlElement
      if (!tagName || el.tagName === tagName) {
        out.push(el)
      }
    }
  }
  return out
}

export function getFirstChildElement(
  parent: XmlNode,
  tagName: string
): XmlElement | null {
  const children = parent.childNodes
  if (!children) return null
  for (let i = 0; i < children.length; i += 1) {
    const node = children.item(i)
    if (node && node.nodeType === 1) {
      const el = node as XmlElement
      if (el.tagName === tagName) {
        return el
      }
    }
  }
  return null
}

export function getChildText(parent: XmlNode, tagName: string): string | undefined {
  const el = getFirstChildElement(parent, tagName)
  if (!el) return undefined
  const text = (el.textContent ?? '').trim()
  return text.length > 0 ? text : undefined
}

export function getChildNumber(parent: XmlNode, tagName: string): number | undefined {
  const raw = getChildText(parent, tagName)
  if (raw === undefined) return undefined
  const num = Number(raw)
  return Number.isFinite(num) ? num : undefined
}

export function setOrCreateChildText(
  doc: XmlDocument,
  parent: XmlElement,
  tagName: string,
  value: string,
  insertBeforeElement?: XmlElement | null
): XmlElement {
  let child = getFirstChildElement(parent, tagName)
  if (!child) {
    child = doc.createElement(tagName)
    if (insertBeforeElement) {
      parent.insertBefore(child, insertBeforeElement)
    } else {
      parent.appendChild(child)
    }
  }
  while (child.firstChild) {
    child.removeChild(child.firstChild)
  }
  child.appendChild(doc.createTextNode(value))
  return child
}

export function removeChildElementsByTag(parent: XmlElement, tagName: string): void {
  const matches = getChildElements(parent, tagName)
  for (let i = 0; i < matches.length; i += 1) {
    parent.removeChild(matches[i])
  }
}

export function computeWrittenMidi(
  step: PitchStep,
  alter: number,
  octave: number
): number {
  return (octave + 1) * 12 + STEP_SEMITONES[step] + alter
}

export function isPitchStep(value: string): value is PitchStep {
  return (
    value === 'A' ||
    value === 'B' ||
    value === 'C' ||
    value === 'D' ||
    value === 'E' ||
    value === 'F' ||
    value === 'G'
  )
}
