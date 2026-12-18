/**
 * Turns Titan Planner's translations into packages/i18n/src/generated: one JSON file for each language, its English text
 * to its translation, plus the texts whose translation differs from form to form under "Form.Control".
 *
 *     node tools/resx-to-json/resx-to-json.ts [path of the Titan Planner clone]
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { fold, plain } from '../../packages/i18n/src/text.ts'

/** What one language is called in TP's file names, and the one name it has here. */
const same: Record<string, string> = {
  'zh-cn': 'zh-Hans', 'zh-tw': 'zh-TW', tw: 'zh-TW', 'zh-hant': 'zh-Hant', 'zh-hans': 'zh-Hans', ja: 'ja-JP', it: 'it-IT', es: 'es-ES', de: 'de-DE', ru: 'ru-RU',
}
const codeOf = (c: string): string => same[c.toLowerCase()] ?? c

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, trimValues: false, isArray: (n) => n === 'data' })
interface Data { '@name': string; '@type'?: string; '@mimetype'?: string; value?: string }

/** A file's texts by name. Sizes, fonts and pictures have a type; ">>x.Name" is the designer's own. */
export function readResx(xml: string): Map<string, string> {
  const doc = parser.parse(xml.replace(/^\uFEFF/, '')) as { root?: { data?: Data[] } }
  const out = new Map<string, string>()
  for (const d of doc.root?.data ?? []) {
    if (d['@type'] || d['@mimetype'] || d['@name'].startsWith('>>') || typeof d.value !== 'string') continue
    if (/\.(AccessibleDescription|ImeMode|Font|ImageKey|FormatString)$/.test(d['@name'])) continue
    out.set(d['@name'], d.value)
  }
  return out
}

/** TP's forms: every .resx without a language, with those of its languages beside it. */
export function findForms(root: string): { form: string; base: string; languages: Map<string, string> }[] {
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith('.resx') && !/(^|[\\/])(bin|obj)([\\/]|$)/.test(f.parentPath.slice(root.length)))
  const forms = new Map<string, { form: string; base: string; languages: Map<string, string> }>()
  const at = (dir: string, form: string) => {
    const key = join(dir, form)
    let f = forms.get(key)
    if (!f) forms.set(key, (f = { form, base: '', languages: new Map() }))
    return f
  }
  for (const f of files.sort((a, b) => (join(a.parentPath, a.name) < join(b.parentPath, b.name) ? -1 : 1))) {
    const name = basename(f.name, '.resx')
    const code = /^(.*)\.([a-z]{2}(?:-[A-Za-z]+)*)$/.exec(name)
    const path = join(f.parentPath, f.name)
    if (!code) at(f.parentPath, name).base = path
    else {
      const all = at(f.parentPath, code[1]!).languages
      // the regular name wins over a stray "zh-cn" beside it
      const c = codeOf(code[2]!)
      if (!all.has(c) || code[2] === c) all.set(c, path)
    }
  }
  return [...forms.values()].filter((f) => f.base !== '')
}

/** The commit and time each text got as it is now, by name, from the clone's history. It only reads. */
export class History {
  readonly #root: string
  readonly #then = new Map<string, Map<string, string>>()
  constructor(root: string) { this.#root = root }
  #git(...args: string[]): string {
    return execFileSync('git', ['-C', this.#root, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, stdio: ['ignore', 'pipe', 'ignore'] })
  }
  #path(file: string): string { return relative(this.#root, file).split(sep).join('/') }
  dates(file: string): Map<string, { commit: string; time: number }> {
    const out = new Map<string, { commit: string; time: number }>()
    let commit = '', time = 0, name: string | undefined
    let blame = ''
    try {
      blame = this.#git('blame', '-w', '--line-porcelain', '--', this.#path(file))
    } catch { /* not in this repository: what cannot be checked is left out */ }
    for (const line of blame.split('\n')) {
      if (/^[0-9a-f]{40} /.test(line)) commit = line.slice(0, 40)
      else if (line.startsWith('author-time ')) time = Number(line.slice(12))
      else if (line.startsWith('\t')) {
        name = /<data name="([^"]+)"/.exec(line)?.[1] ?? name
        if (name !== undefined && line.includes('<value>')) {
          out.set(name, { commit, time })
          name = undefined
        }
      }
    }
    return out
  }
  /** The text of that name in the file as it was in a commit. */
  textAt(commit: string, file: string, name: string): string | undefined {
    const key = `${commit}:${this.#path(file)}`
    let texts = this.#then.get(key)
    if (!texts) {
      try {
        texts = readResx(this.#git('show', key))
      } catch { texts = new Map() } // the file was elsewhere then
      this.#then.set(key, texts)
    }
    return texts.get(name)
  }
}
/**
 * Flight modes keep ArduPilot's names, which is what the vehicle reports and the mode lists show. TP's Chinese has "Manual" for Loiter, and
 * "Land" is the ground in Azerbaijani, Indonesian and Korean.
 */
const modes = new Set('acro,alt hold,althold,auto,autotune,avoid adsb,brake,circle,cruise,drift,fbwa,fbwb,flip,flowhold,follow,guided,hold,initialising,land,loiter,manual,poshold,position,qacro,qautotune,qhover,qland,qloiter,qrtl,qstabilize,rtl,simple,smart rtl,smartrtl,sport,stabilize,steering,surface,surftrak,systemid,takeoff,thermal,throw,training,turtle,zigzag'.split(','))
const bare = (s: string): string => fold(plain(s)).replace(/[^\p{L}\p{N}{}]+/gu, '')

export interface Language { texts: Record<string, string>; keys: Record<string, string> }
/**
 * With `history`, a translation of what the control said before is left out. TP's "Loiter" button once was "Manual", and is "Manuel" in
 * French to this day: by its English text that word would come to name a flight mode wrongly.
 */
export function convert(root: string, history?: History): Map<string, Language> {
  // votes: language, English text, translation, how many forms say so
  const votes = new Map<string, Map<string, Map<string, string[]>>>()
  for (const { form, base, languages } of findForms(root)) {
    const english = readResx(readFileSync(base, 'utf8'))
    if (!languages.size) continue
    const since = history?.dates(base)
    for (const [code, path] of languages) {
      const written = history?.dates(path)
      const lang = votes.get(code) ?? votes.set(code, new Map()).get(code)!
      for (const [name, value] of readResx(readFileSync(path, 'utf8'))) {
        const en = plain(english.get(name) ?? '')
        const text = plain(value)
        // a letter: numbers and "..." need no translation
        if (modes.has(fold(en)) || !/\p{L}/u.test(en) || text === '' || /^(System|MissionPlanner)\./.test(en)) continue
        const now = since?.get(name), then = written?.get(name)
        if (history && (!now || !then)) continue
        if (history && now && then && then.time < now.time) {
          const was = history.textAt(then.commit, base, name)
          if (was === undefined || bare(was) !== bare(en)) continue
        }
        const said = lang.get(en) ?? lang.set(en, new Map()).get(en)!
        said.set(text, [...(said.get(text) ?? []), `${form}.${name.replace(/\.Text$/, '')}`])
      }
    }
  }
  const out = new Map<string, Language>()
  for (const [code, lang] of [...votes].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const texts: Record<string, string> = {}
    const keys: Record<string, string> = {}
    const counts = new Map<string, number>()
    for (const [en, said] of [...lang].sort(([a], [b]) => (a < b ? -1 : 1))) {
      // a translation before the English a translator left, then most forms' word for it, then that of the screens used most
      const [best] = [...said].sort((a, b) => Number(a[0] === en) - Number(b[0] === en) || b[1].length - a[1].length || rank(a[1]) - rank(b[1]))
      if (best![0] !== en && fits(en, best![0])) {
        texts[en] = best![0]
        counts.set(en, best![1].length)
      }
      for (const [text, names] of said) if (text !== texts[en] && fits(en, text)) for (const n of names) keys[n] = text
    }
    // "Status" as "Kalibrierung": a word that more forms have for another English text was put in the wrong place
    const owner = new Map<string, string>()
    for (const [en, text] of Object.entries(texts)) if (!owner.has(text) || counts.get(en)! > counts.get(owner.get(text)!)!) owner.set(text, en)
    for (const [en, text] of Object.entries(texts)) {
      const first = owner.get(text)!
      if (counts.get(first)! > counts.get(en)! && !related(first, en)) delete texts[en]
    }
    if (Object.keys(texts).length) out.set(code, { texts, keys })
  }
  return out
}
const main = ['FlightData.', 'FlightPlanner.', 'MainV2.', 'ConfigPlanner.', 'ConfigRawParams.']
const rank = (names: string[]): number => Math.min(...names.map((n) => (main.findIndex((m) => n.startsWith(m)) + main.length + 1) % (main.length + 1)))
const placeholders = (s: string): string => (s.match(/\{\d+/g) ?? []).sort().join()
/** Not a text of another thing: with the same {0}, and not several times as long as a short English one ("Settings" as the German for "general compass settings"). */
const fits = (en: string, text: string): boolean => placeholders(en) === placeholders(text) && (en.length > 30 || text.length <= Math.max(14, en.length * 2.5))
const wordsOf = (s: string): string[] => fold(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
const related = (a: string, b: string): boolean => {
  const all = wordsOf(b)
  return wordsOf(a).some((w) => all.some((x) => x.startsWith(w) || w.startsWith(x)))
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? join(import.meta.dirname, '../../../TitanPlanner'))
  const out = resolve(import.meta.dirname, '../../packages/i18n/src/generated')
  const languages = convert(root, new History(root))
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  for (const [code, lang] of languages) {
    writeFileSync(join(out, `${code}.json`), JSON.stringify(lang, null, 1) + '\n')
    console.log(code, Object.keys(lang.texts).length, Object.keys(lang.keys).length)
  }
}
