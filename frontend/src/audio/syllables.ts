import { lyricLanguages, type LyricLanguage, type NormalizedScore } from '@notetool/shared'
import type { SoundMode } from './audio-provider'

export function isSinging(mode: SoundMode): mode is `sing-${LyricLanguage}` {
  return !!singingLanguage(mode)
}

export function singingLanguage(mode: SoundMode): LyricLanguage | undefined {
  if (typeof mode !== 'string') return undefined
  const code = mode.slice(5)
  return mode.startsWith('sing-') && Object.prototype.hasOwnProperty.call(lyricLanguages, code)
    ? (code as LyricLanguage)
    : undefined
}

// One symbol per sound. Uppercase denotes additional vowels or consonants.
// Common irregular words and syllables take precedence over spelling rules.
const english = new Map(
  Object.entries({
    the: 'D@',
    this: 'DIs',
    that: 'Dat',
    these: 'Diz',
    those: 'DoUz',
    they: 'DeI',
    there: 'DEr',
    through: 'Tru',
    though: 'DoU',
    of: '@v',
    to: 'tu',
    for: 'fOr',
    you: 'yu',
    your: 'yOr',
    our: 'aUr',
    all: 'Ol',
    and: 'and',
    a: '@',
    i: 'aI',
    my: 'maI',
    me: 'mi',
    we: 'wi',
    he: 'hi',
    she: 'Si',
    is: 'Iz',
    his: 'hIz',
    was: 'wOz',
    are: 'Ar',
    one: 'wVn',
    once: 'wVns',
    on: 'On',
    what: 'wVt',
    love: 'lVv',
    come: 'kVm',
    some: 'sVm',
    world: 'wRld',
    have: 'hav',
    give: 'gIv',
    do: 'du',
    oh: 'oU',
    o: 'oU',
    so: 'soU',
    no: 'noU',
    go: 'goU',
    snow: 'snoU',
    now: 'naU',
    how: 'haU',
    hey: 'heI',
    yeah: 'yE',
    way: 'weI',
    say: 'seI',
    day: 'deI',
    may: 'meI',
    play: 'pleI',
    jin: 'JIN',
    jing: 'JIN',
    gle: 'g@l',
    bells: 'bElz',
    sleigh: 'sleI',
    ride: 'raId',
    horse: 'hOrs',
    fields: 'fildz',
    laugh: 'laf',
    lau: 'la',
    ghing: 'fIN',
    ma: 'meI',
    spi: 'spI',
    rits: 'rIts',
    bright: 'braIt',
    night: 'naIt',
    oer: 'Or',
    dn: 'd@n',
    ba: 'bA',
    va: 'vA',
    da: 'dA',
    la: 'lA',
    sun: 'sVn',
    heart: 'hArt',
    earth: 'RT',
    shall: 'Sal',
    were: 'wR',
    when: 'wEn',
    where: 'wEr',
    therefore: 'DErfOr',
    again: '@gEn',
    high: 'haI',
    why: 'waI',
    by: 'baI',
    sky: 'skaI',
    down: 'daUn',
    out: 'aUt',
    up: 'Vp',
    new: 'nu',
    true: 'tru',
    laughing: 'lafIN',
    hear: 'hir',
    here: 'hir',
    us: 'Vs',
    great: 'greIt',
    word: 'wRd',
    good: 'gUd',
    had: 'had',
    who: 'hu',
    whose: 'huz',
    beautiful: 'byutIf@l',
    hal: 'hal',
    le: 'lE',
    lu: 'lu',
    jah: 'yA',
    grace: 'greIs',
    peace: 'pis',
    joy: 'JOI'
  })
)
const rules: Record<LyricLanguage, [RegExp, string][]> = {
  eng: [
    [/tion/g, 'S@n'],
    [/eigh|ai|ay/g, 'ĒI'],
    [/igh/g, 'aI'],
    [/ee|ea/g, 'Ī'],
    [/oo/g, 'Ū'],
    [/ou|ow/g, 'aU'],
    [/oi|oy/g, 'OI'],
    [/ar/g, 'Ar'],
    [/or/g, 'Or'],
    [/er|ir|ur/g, 'R'],
    [/sh/g, 'S'],
    [/ch/g, 'C'],
    [/th/g, 'T'],
    [/ng/g, 'N'],
    [/ph/g, 'f'],
    [/ck/g, 'k'],
    [/c(?=[eiy])/g, 's'],
    [/c/g, 'k'],
    [/j/g, 'J'],
    [/y$/g, 'Ī'],
    [/e/g, 'E'],
    [/i/g, 'I'],
    [/o/g, 'O'],
    [/u/g, 'V']
  ],
  fin: [
    [/ng/g, 'N'],
    [/nk/g, 'Nk'],
    [/j/g, 'y'],
    [/ä/g, 'a'],
    [/ö/g, 'F'],
    [/å/g, 'o']
  ],
  swe: [
    [/sj|skj|stj|sk(?=[eiyäö])/g, 'S'],
    [/kj|tj|k(?=[eiyäö])/g, 'S'],
    [/ng/g, 'N'],
    [/j/g, 'y'],
    [/å/g, 'o'],
    [/ä/g, 'E'],
    [/ö/g, 'F']
  ],
  deu: [
    [/sch/g, 'S'],
    [/ch/g, 'X'],
    [/ei|ai/g, 'aI'],
    [/eu|äu/g, 'OI'],
    [/ie/g, 'i'],
    [/au/g, 'aU'],
    [/ng/g, 'N'],
    [/z/g, 'ts'],
    [/v/g, 'f'],
    [/w/g, 'v'],
    [/j/g, 'y'],
    [/ä/g, 'E'],
    [/ö/g, 'F'],
    [/ü/g, 'Y']
  ],
  fra: [
    [/eau|au/g, 'o'],
    [/ou/g, 'u'],
    [/oi/g, 'wa'],
    [/ai|è|ê/g, 'E'],
    [/eu|œu/g, 'F'],
    [/ch/g, 'S'],
    [/gn/g, 'ny'],
    [/j|g(?=[eiy])/g, 'Z'],
    [/c(?=[eiy])/g, 's'],
    [/qu|c/g, 'k'],
    [/h/g, ''],
    [/[stdxz]$/g, ''],
    [/e$/g, '@']
  ],
  ita: [
    [/gli/g, 'ly'],
    [/gn/g, 'ny'],
    [/sc(?=[ei])/g, 'S'],
    [/ch/g, 'k'],
    [/gh/g, 'g'],
    [/c(?=[ei])/g, 'C'],
    [/g(?=[ei])/g, 'J'],
    [/c/g, 'k'],
    [/z/g, 'ts'],
    [/h/g, '']
  ],
  spa: [
    [/ch/g, 'C'],
    [/ll|y/g, 'y'],
    [/ñ/g, 'ny'],
    [/j|g(?=[ei])/g, 'X'],
    [/qu/g, 'k'],
    [/c(?=[ei])|z/g, 's'],
    [/c/g, 'k'],
    [/h/g, ''],
    [/v/g, 'b']
  ]
}
const vowels = /[AaEeIiOoUuV@RFY]/
export function phones(text: string, lang: LyricLanguage) {
  let s = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^a-zà-ÿœ]/g, '')
    .slice(0, 48)
  if (lang === 'eng' && english.has(s)) return english.get(s)!
  if (lang === 'fin' || lang === 'swe') s = s.replace(/a/g, 'A')
  if (lang === 'fin' || lang === 'swe') s = s.replace(/y/g, 'Y')
  if (lang === 'fra') s = s.replace(/(^|[^oae])u/g, '$1Y')
  if (lang === 'spa' && s === 'y') return 'i'
  if (lang === 'eng' && s.length >= 4)
    s = s.replace(
      /([aeiou])([^aeiou])e$/g,
      (_, v: string, c: string) =>
        (({ a: 'ĒI', e: 'Ī', i: 'aI', o: 'ŌU', u: 'yŪ' }) as Record<string, string>)[v] + c
    )
  for (const [pattern, replacement] of rules[lang]) s = s.replace(pattern, replacement)
  if (!['fin', 'swe', 'eng'].includes(lang)) s = s.replace(/a/g, 'A')
  s = s
    .replace(/Ē/g, 'e')
    .replace(/Ī/g, 'i')
    .replace(/Ō/g, 'o')
    .replace(/Ū/g, 'u')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/x/g, 'ks')
    .replace(/q|c/g, 'k')
    .replace(/(.)\1+/g, '$1')
  if (!s) return ''
  if (!vowels.test(s)) return s + '@'
  return s
}

// Resolve once per score and verse. Extend a vowel over untexted notes
// in the same voice, moving its closing consonants to the last note.
export function syllables(score: NormalizedScore, lang: LyricLanguage, verse?: string) {
  const map = new Map<string, string>()
  for (const part of score.parts) {
    const verseId =
      verse && part.notes.some((n) => n.verses?.some((v) => v.number === verse))
        ? verse
        : part.notes.find((n) => n.verses?.length)?.verses?.[0].number
    const lines = new Map<string, { id: string; end: number; phone: string }>()
    for (const n of part.notes) {
      const key = n.staff + ':' + n.voice
      if (n.isRest) {
        lines.delete(key)
        continue
      }
      const prev = lines.get(key)
      const linked = prev && Math.abs(prev.end - n.startQuarter) < 0.001
      const end = n.startQuarter + n.durationQuarters
      if (n.tieStop && linked) {
        prev.end = end
        map.set(n.id, prev.phone.slice(Math.max(0, prev.phone.search(vowels))))
        continue
      }
      const lyric =
        verseId && n.verses?.length
          ? n.verses.find((v) => v.number === verseId)?.text
          : n.lyric
      let phone = phones(lyric ?? '', lang)
      if (!phone && linked && !n.lyric) {
        const cut = prev.phone.search(vowels)
        if (cut >= 0) {
          let last = cut
          while (vowels.test(prev.phone[last + 1] ?? '')) last++
          map.set(prev.id, prev.phone.slice(0, last + 1))
          phone = prev.phone.slice(last)
        }
      }
      if (!phone) phone = 'A'
      map.set(n.id, phone)
      if (!n.isChord) lines.set(key, { id: n.id, end, phone })
    }
  }
  return map
}
