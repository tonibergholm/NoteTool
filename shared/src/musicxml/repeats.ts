import { getChildElements, parseXmlDom, serializeXmlDom } from './xml-helpers.js'
import type { Element } from '@xmldom/xmldom'

// Produce a separate linear rehearsal draft. The source score retains its barlines.
export function expandRepeats(xml: string) {
  const doc = parseXmlDom(xml)
  const parts = getChildElements(doc.documentElement!, 'part')
  const bars = parts.map((p) => getChildElements(p, 'measure'))
  const count = bars[0]?.length
  if (!count || bars.some((b) => b.length !== count))
    throw Error('Align all staves in a notation editor first.')
  if (/\b(dacapo|dalsegno|tocoda|fine)=|<(segno|coda|measure-repeat)\b/i.test(xml))
    throw Error('Expand jumps and measure repeats in your notation editor.')
  const order: number[] = []
  let start = 0,
    inside = false,
    first = -1,
    found = false,
    second = false
  for (let i = 0; i < count; i++) {
    const controls = bars.map((b) =>
      getChildElements(b[i], 'barline').flatMap((line) =>
        getChildElements(line).filter((c) => ['repeat', 'ending'].includes(c.tagName))
      )
    )
    const marks = controls.find((c) => c.length) ?? []
    const signature = (marks: Element[]) =>
      marks
        .map((m) =>
          [
            m.tagName,
            ...['direction', 'times', 'type', 'number'].map((k) => m.getAttribute(k))
          ].join(':')
        )
        .join('|')
    if (controls.some((c) => c.length && signature(c) !== signature(marks)))
      throw Error('Repeat signs differ between parts.')
    const forward = marks.find((m) => m.getAttribute('direction') === 'forward')
    const back = marks.find((m) => m.getAttribute('direction') === 'backward')
    if (forward) {
      if (inside) throw Error('Nested repeats need manual expansion.')
      start = i
      inside = true
    }
    const ending = marks.find(
      (m) => m.tagName === 'ending' && m.getAttribute('type') === 'start'
    )
    if (second && ending?.getAttribute('number') !== '2') throw Error('Missing second ending.')
    if (ending) {
      const n = ending.getAttribute('number')
      if (n === '1' && !second && first < 0) first = i
      else if (n !== '2' || !second)
        throw Error('Only paired first and second endings are supported.')
    }
    second = false
    order.push(i)
    if (back) {
      const times = Number(back.getAttribute('times') || 2)
      if (!Number.isInteger(times) || times < 2 || times > 8 || (first >= 0 && times !== 2))
        throw Error('Unsupported repeat count.')
      const end = first >= 0 ? first : i + 1
      if (end <= start) throw Error('Invalid repeat range.')
      for (let pass = 1; pass < times; pass++) for (let n = start; n < end; n++) order.push(n)
      second = first >= 0
      first = -1
      inside = false
      start = i + 1
      found = true
    }
  }
  if (!found || inside || first >= 0 || second)
    throw Error('Check incomplete repeat signs and endings.')
  parts.forEach((part, index) => {
    const source = bars[index]
    source.forEach((m) => part.removeChild(m))
    order.forEach((pos, seq) => {
      const copy = source[pos].cloneNode(true) as Element
      for (const line of getChildElements(copy, 'barline')) {
        if (getChildElements(line).some((c) => ['repeat', 'ending'].includes(c.tagName)))
          copy.removeChild(line)
      }
      if (seq && pos < order[seq - 1]) {
        // Restore inherited key, divisions, time and clef at a backwards jump.
        const attr = doc.createElement('attributes')
        for (const tag of ['divisions', 'key', 'time', 'staves', 'clef', 'transpose']) {
          for (let j = pos; j >= 0; j--) {
            const values = getChildElements(source[j], 'attributes').flatMap((a) =>
              getChildElements(a, tag)
            )
            if (values.length) {
              if (j !== pos) values.forEach((v) => attr.appendChild(v.cloneNode(true)))
              break
            }
          }
        }
        if (attr.firstChild) copy.insertBefore(attr, copy.firstChild)
      }
      for (const n of getChildElements(copy, 'note')) n.removeAttribute('id')
      part.appendChild(copy)
    })
  })
  return serializeXmlDom(doc)
}
