// Adapted VocalSet sustained vowels (CC BY 4.0). See THIRD_PARTY.md.
import bank from './vowels.json'

const decoded = new Map<string, Float32Array>()
function decode(take: (typeof bank)[number]) {
  const id = take.singer + take.note
  let pcm = decoded.get(id)
  if (!pcm) {
    const bytes = atob(take.data)
    pcm = new Float32Array(bytes.length)
    for (let i = 0; i < bytes.length; i++) {
      const code = (bytes.charCodeAt(i) << 24) >> 24
      pcm[i] = (Math.sign(code) * (256 ** (Math.abs(code) / 127) - 1)) / 255
    }
    decoded.set(id, pcm)
  }
  return pcm
}

// Render four independently phased voices. Favor the closest pitch, with a
// second recording near transitions to avoid abrupt changes in vocal color.
export function ensemble(
  midi: number,
  name: string,
  random: () => number,
  pop: boolean,
  rate: number
) {
  const upper =
    /sop|alt|mezzo|^[sa]\d?\b/.test(name) ||
    (!/ten|bass|barit|^[tb]\d?\b/.test(name) && midi >= 60)
  const available = bank.filter((t) => t.singer.startsWith(upper ? 'f' : 'm'))
  const roots = [...new Set(available.map((t) => t.note))].sort(
    (a, b) => Math.abs(a - midi) - Math.abs(b - midi)
  )
  const length = rate * 2,
    overlap = Math.round(rate * 0.1)
  const channels = [new Float32Array(length), new Float32Array(length)]
  const shift = Math.floor(random() * 3)
  for (let n = 0; n < 4; n++) {
    const root = roots[n === 3 && Math.abs(roots[1] - midi) <= 7 ? 1 : 0]
    const group = available.filter((t) => t.note === root)
    const pcm = decode(group[(shift + n) % group.length])
    const ratio = (14700 / rate) * 2 ** ((midi - root + (n - 1.5) * 0.032) / 12)
    let pos = random() * pcm.length
    const pan = (n - 1.5) * 0.23
    const angle = random() * Math.PI * 2
    const speed = ((4.6 + random()) * 2 * Math.PI) / rate
    let step = ratio
    for (let i = 0; i < length + overlap; i++) {
      if (i % 32 === 0)
        step = ratio * (1 + (pop ? 0.0018 : 0.004) * Math.sin(angle + i * speed))
      const k = Math.floor(pos)
      const j = i % length
      const fade = i < overlap ? i / overlap : i >= length ? 1 - j / overlap : 1
      const value = 0.28 * fade * (pcm[k] + (pos - k) * (pcm[(k + 1) % pcm.length] - pcm[k]))
      channels[0][j] += value * (1 - pan)
      channels[1][j] += value * (1 + pan)
      pos += step
      if (pos >= pcm.length) pos -= pcm.length
    }
  }
  return channels
}
