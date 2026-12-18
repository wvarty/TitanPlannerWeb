/**
 * TP's translations, looked up by its English text: what a screen says in English is also its key, so a text TP has is translated
 * wherever it stands, and one it does not have stays English. TP L10N.cs and the .resx files beside its forms.
 */
import { fold, plain } from './text.ts'

interface Texts { texts: Record<string, string>; keys: Record<string, string> }
const json = { with: { type: 'json' } } as const
const files: Record<string, () => Promise<{ default: Texts }>> = {
  'zh-Hans': () => import('./generated/zh-Hans.json', json), 'zh-Hant': () => import('./generated/zh-Hant.json', json), 'zh-TW': () => import('./generated/zh-TW.json', json),
  'ru-RU': () => import('./generated/ru-RU.json', json), 'ru-KZ': () => import('./generated/ru-KZ.json', json), fr: () => import('./generated/fr.json', json),
  pl: () => import('./generated/pl.json', json), 'it-IT': () => import('./generated/it-IT.json', json), 'es-ES': () => import('./generated/es-ES.json', json),
  'de-DE': () => import('./generated/de-DE.json', json), 'ja-JP': () => import('./generated/ja-JP.json', json), 'id-ID': () => import('./generated/id-ID.json', json),
  'ko-KR': () => import('./generated/ko-KR.json', json), ar: () => import('./generated/ar.json', json), pt: () => import('./generated/pt.json', json),
  tr: () => import('./generated/tr.json', json), uk: () => import('./generated/uk.json', json), 'az-Latn-AZ': () => import('./generated/az-Latn-AZ.json', json),
}
/** Those of TP's list (ConfigPlanner.cs), under their own names, and Azerbaijani, which it has the texts of but does not offer. */
export const languages: readonly { code: string; name: string }[] = [
  ['en-US', 'English'], ['zh-Hans', '中文（简体）'], ['zh-TW', '中文（台灣）'], ['ru-RU', 'Русский'], ['fr', 'Français'], ['pl', 'Polski'], ['it-IT', 'Italiano'], ['es-ES', 'Español'],
  ['de-DE', 'Deutsch'], ['ja-JP', '日本語'], ['id-ID', 'Indonesia'], ['ko-KR', '한국어'], ['ar', 'العربية'], ['pt', 'Português'], ['tr', 'Türkçe'], ['ru-KZ', 'Русский (Казахстан)'],
  ['uk', 'Українська'], ['az-Latn-AZ', 'Azərbaycan'],
].map(([code, name]) => ({ code: code!, name: name! }))
/** Where a text is looked for when the language itself does not have it. */
const behind: Record<string, string> = { 'zh-TW': 'zh-Hant', 'ru-RU': 'ru-KZ', 'ru-KZ': 'ru-RU' }

/** The one of `languages` that a culture name means: TP's setting has "Fr" and "Pl", a system has "de-AT" and "zh-CN". */
export function languageOf(tag: string): string {
  const t = fold(tag)
  const exact = languages.find((l) => fold(l.code) === t)
  if (exact) return exact.code
  if (/^zh\b/.test(t)) return /-(tw|hk|mo|hant)\b/.test(t) ? 'zh-TW' : 'zh-Hans'
  return languages.find((l) => fold(l.code).split('-')[0] === t.split('-')[0])?.code ?? 'en-US'
}

export class Dictionary {
  readonly #texts = new Map<string, string>()
  readonly #keys = new Map<string, string>()
  /** The first has the word. */
  constructor(...all: Texts[]) {
    for (const { texts, keys } of all) {
      for (const [k, v] of Object.entries(texts)) {
        if (!this.#texts.has(k)) this.#texts.set(k, v)
      }
      for (const [k, v] of Object.entries(keys)) if (!this.#keys.has(k)) this.#keys.set(k, v)
    }
    // "Full parameter list" for "Full Parameter List", after every exact one
    for (const [k, v] of [...this.#texts]) {
      const f = `\0${fold(k)}`
      if (!this.#texts.has(f)) this.#texts.set(f, v)
    }
  }
  /** `key`: TP's "Form.Control", where its translation there is another one. */
  get(english: string, key?: string): string | undefined {
    const own = key === undefined ? undefined : this.#keys.get(key)
    if (own !== undefined) return own
    const find = (s: string) => this.#texts.get(s) ?? this.#texts.get(`\0${fold(s)}`)
    const text = plain(english)
    const whole = find(text)
    if (whole !== undefined) return whole
    const [, body, end] = /^(.*?)\s*(:|\.{3}|…)$/s.exec(text) ?? [undefined, text, '']
    const without = find(body!) ?? (end ? undefined : find(`${body}:`)?.replace(/\s*[:：]$/, ''))
    return without === undefined ? undefined : without + end
  }
}

let now = 'en-US'
let dictionary: Dictionary | undefined
const listeners = new Set<() => void>()
export const language = (): string => now
export const onLanguage = (cb: () => void): (() => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
let asked = 0
/** Loads a language and tells everyone. The last one asked for wins, whichever is read first. */
export async function setLanguage(tag: string): Promise<void> {
  const code = languageOf(tag)
  const mine = ++asked
  const read = await Promise.all([code, behind[code]].map(async (c) => (c === undefined ? undefined : (await files[c]?.())?.default)))
  if (mine !== asked || code === now) return
  const found = read.filter((d) => d !== undefined)
  dictionary = found.length ? new Dictionary(...found) : undefined
  now = code
  for (const cb of [...listeners]) cb()
}
export const t = (english: string, key?: string): string => dictionary?.get(english, key) ?? english
