import JSZip from 'jszip'
import { getFirstChildElement, parseXmlDom } from './xml-helpers.js'
import { DOMParser, MIME_TYPE } from '@xmldom/xmldom'

function isZipBuffer(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  )
}

function findRootfilePath(containerXml: string): string | undefined {
  try {
    const parser = new DOMParser()
    const doc = parser.parseFromString(containerXml, MIME_TYPE.XML_APPLICATION)
    const root = doc?.documentElement
    if (!root) return undefined
    const rootfiles = getFirstChildElement(root, 'rootfiles')
    if (!rootfiles) return undefined
    const rootfile = getFirstChildElement(rootfiles, 'rootfile')
    if (!rootfile) return undefined
    const fullPath = rootfile.getAttribute('full-path')
    return fullPath ? fullPath.trim() : undefined
  } catch {
    return undefined
  }
}

/**
 * Extracts MusicXML UTF-8 text from either a raw `.musicxml`/`.xml` buffer
 * or a compressed `.mxl` ZIP container.
 */
export async function extractMusicXmlFromBuffer(
  data: ArrayBuffer | Uint8Array,
  fileName?: string
): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)

  const looksLikeMxl =
    isZipBuffer(bytes) ||
    (fileName ? fileName.toLowerCase().endsWith('.mxl') : false)

  if (!looksLikeMxl) {
    const text = new TextDecoder('utf-8').decode(bytes)
    // Validate early that it is parseable score-partwise MusicXML
    parseXmlDom(text)
    return text
  }

  const zip = await JSZip.loadAsync(bytes)
  const containerEntry = zip.file('META-INF/container.xml')
  let targetPath: string | undefined

  if (containerEntry) {
    const containerXml = await containerEntry.async('string')
    targetPath = findRootfilePath(containerXml)
  }

  if (!targetPath || !zip.file(targetPath)) {
    const allPaths = Object.keys(zip.files).filter((name) => {
      const entry = zip.files[name]
      if (!entry || entry.dir) return false
      if (name.startsWith('META-INF/')) return false
      const lower = name.toLowerCase()
      return lower.endsWith('.musicxml') || lower.endsWith('.xml')
    })
    targetPath = allPaths[0]
  }

  if (!targetPath) {
    throw new Error('MXL archive does not contain a MusicXML root document.')
  }

  const targetEntry = zip.file(targetPath)
  if (!targetEntry) {
    throw new Error(`Referenced rootfile "${targetPath}" was not found in MXL archive.`)
  }

  const xmlText = await targetEntry.async('string')
  parseXmlDom(xmlText)
  return xmlText
}
