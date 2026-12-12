// Adapted VocalSet recordings, CC BY 4.0. See THIRD_PARTY.md.
import open from './vowels.json'
import diction from './diction.json'
import { decode } from './ensemble'

const pools = [...open.map((t) => ({ ...t, vowel: 'a' })), ...diction]
const colors: Record<string, string> = {
  A: 'a',
  a: 'a',
  V: 'a',
  e: 'e',
  E: 'e',
  I: 'i',
  i: 'i',
  O: 'o',
  o: 'o',
  U: 'u',
  u: 'u',
  '@': 'o',
  F: 'e',
  Y: 'u',
  R: 'o'
}

export function layerVowels(
  pcm: Float32Array,
  phones: string,
  lengths: number[],
  midi: number,
  part: string,
  id: string,
  rate: number
) {
  const upper =
    /sop|alt|mezzo|^[sa]\d/i.test(part) ||
    (!/ten|bass|barit|^[tb]\d/i.test(part) && midi >= 60)
  const takeGroup = upper ? 'f' : 'm'
  let seed = 298741
  for (const c of part + '|' + id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const bed = new Float32Array(pcm.length)
  const weight = new Float32Array(pcm.length)
  let start = 0
  for (let n = 0; n < phones.length; n++) {
    const phone = phones[n],
      color = colors[phone]
    const end = start + lengths[n]
    if (color) {
      const choices = pools.filter((t) => t.vowel === color && t.singer[0] === takeGroup)
      const distance = Math.min(...choices.map((t) => Math.abs(t.note - midi)))
      const nearest = choices.filter((t) => Math.abs(t.note - midi) === distance)
      const fade = Math.min(Math.round(rate * 0.03), Math.floor(lengths[n] * 0.35))
      const from = Math.max(0, start - Math.floor(fade * 0.5)),
        to = Math.min(pcm.length, end + Math.floor(fade * 0.5))
      const offset = Math.floor(rand() * nearest.length)
      for (let v = 0; v < 3; v++) {
        const take = nearest[(v + offset) % nearest.length]
        const source = decode(take)
        const ratio = (14700 / rate) * 2 ** ((midi - take.note + (v - 1) * 0.042) / 12)
        let pos = rand() * source.length
        const angle = rand() * Math.PI * 2
        const vibrato = ((4.8 + 0.8 * rand()) * Math.PI * 2) / rate
        let delta = ratio
        for (let j = from; j < to; j++) {
          if ((j - from) % 32 === 0) {
            const depth = 0.002 + 0.005 * Math.min(1, j / (rate * 0.25))
            delta =
              ratio *
              (1 +
                depth * Math.sin(angle + j * vibrato) -
                0.012 * Math.exp(-j / (rate * 0.032)))
          }
          const index = Math.floor(pos)
          const value =
            source[index] +
            (pos - index) * (source[(index + 1) % source.length] - source[index])
          const mix = Math.min(
            1,
            (j - from) / Math.max(1, fade),
            (to - j - 1) / Math.max(1, fade)
          )
          bed[j] += value * mix * (v === 0 ? 0.25 : 0.22)
          if (!v) weight[j] += mix
          pos += delta
          if (pos >= source.length) pos -= source.length
        }
      }
    }
    start = end
  }
  const ramp = Math.min(rate * 0.018, pcm.length * 0.15)
  for (let i = 0; i < pcm.length; i++) {
    const edge = Math.min(1, i / ramp, (pcm.length - 1 - i) / ramp)
    pcm[i] = pcm[i] * (1 - 0.79 * Math.min(1, weight[i])) + bed[i] * edge
  }
}
