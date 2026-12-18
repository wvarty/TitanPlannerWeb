import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'

type Listener = (changed: Record<string, string | null>) => void
const firstProfile = 'Default'

/** TP's config.xml: an element for each setting, "/" in its key written "____". */
export function parseTpConfig(xml: string): Record<string, string> {
  const entity: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
  const text = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex?: string, dec?: string, name?: string) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (entity[name ?? ''] ?? whole))
  return Object.fromEntries([...xml.matchAll(/<([^\s<>/!?]+)(?:\s*\/>|>([^<]*)<\/\1>)/g)].map(([, k, v]) => [k!.replaceAll('____', '/'), text(v ?? '')]))
}

/**
 * TP's settings (ExtLibs/Utilities/Settings.cs): one flat map of text under TP's keys, as JSON. Each profile is a file of its
 * own beside the first one, settings_<name>.json, and profile.txt names the one in use.
 */
export class Settings {
  readonly #first: string
  readonly #defaults: Record<string, string>
  readonly #values = new Map<string, string>()
  readonly #listeners = new Set<Listener>()
  #profile = firstProfile

  /** `defaults`: settings a build comes with, TP's custom.config.xml; the user's own go over them */
  constructor(file: string, defaults: Record<string, string> = {}) {
    this.#first = file
    this.#defaults = defaults
    try {
      const name = readFileSync(this.#profileFile, 'utf8').trim()
      if (name && existsSync(this.#file(name))) this.#profile = name
      else if (name && name !== firstProfile) console.error(`The settings profile ${name} is gone; ${firstProfile} is used instead`)
    } catch {
      // never another one
    }
    for (const [k, v] of Object.entries({ ...defaults, ...this.#read(this.#profile) })) this.#values.set(k, v)
  }

  get #profileFile(): string { return join(dirname(this.#first), 'profile.txt') }
  #file(profile: string): string {
    return profile === firstProfile ? this.#first : join(dirname(this.#first), `settings_${profile}.json`)
  }
  #read(profile: string): Record<string, string> {
    const file = this.#file(profile)
    let text: string
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      return {} // first start
    }
    try {
      return Object.fromEntries(Object.entries(JSON.parse(text) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'))
    } catch (e) {
      console.error(`The settings could not be read; keeping them as ${file}.bad`, e)
      renameSync(file, `${file}.bad`)
      return {}
    }
  }

  all(): Record<string, string> {
    return Object.fromEntries([...this.#values].sort(([a], [b]) => (a < b ? -1 : 1)))
  }
  get(key: string): string | undefined {
    return this.#values.get(key)
  }
  /** TP writes booleans as "True" and "False", and reads them in any case. */
  bool(key: string, otherwise: boolean): boolean {
    const v = this.#values.get(key)?.trim().toLowerCase()
    return v === 'true' ? true : v === 'false' ? false : otherwise
  }
  int(key: string): number | undefined {
    const v = this.#values.get(key)
    return v !== undefined && /^-?\d+$/.test(v) ? Number(v) : undefined
  }
  set(values: Record<string, string | null>): void {
    const changed = Object.entries(values).filter(([k, v]) => (this.#values.get(k) ?? null) !== v)
    if (!changed.length) return
    for (const [k, v] of changed) {
      if (v === null) this.#values.delete(k)
      else this.#values.set(k, v)
    }
    this.#save()
    for (const cb of this.#listeners) cb(Object.fromEntries(changed))
  }
  onChange(cb: Listener): () => void {
    this.#listeners.add(cb)
    return () => this.#listeners.delete(cb)
  }

  // ---- profiles

  get profile(): string { return this.#profile }
  profiles(): string[] {
    const names = readdirSync(dirname(this.#first)).flatMap((f) => /^settings_(\w+)\.json$/.exec(f)?.[1] ?? [])
    return [firstProfile, ...names.sort((a, b) => a.localeCompare(b))]
  }
  /** Keeps the settings in use under a name, which is the profile in use from then on. */
  saveAs(name: string): void {
    if (!/^[A-Za-z0-9_]{1,20}$/.test(name)) throw new Error('Configuration name can only contain letters (A-Z), numbers (0-9), and underscores.')
    // Windows and macOS take two names that differ in case as one file
    const same = this.profiles().find((p) => p.toLowerCase() === name.toLowerCase())
    const to = same === firstProfile ? firstProfile : name
    if (same !== undefined && same !== to) rmSync(this.#file(same), { force: true })
    this.#use(to)
    this.#save()
  }
  /** One that was made elsewhere, beside the one in use. False when there is one of that name, which stays. */
  addProfile(name: string, values: Record<string, string>): boolean {
    mkdirSync(dirname(this.#first), { recursive: true })
    if (this.profiles().some((p) => p.toLowerCase() === name.toLowerCase())) return false
    writeFileSync(this.#file(name), JSON.stringify(values, null, 1), { flag: 'wx' })
    return true
  }
  /** Goes over to another one. What is set now is in its own file already. */
  load(name: string): void {
    if (!this.profiles().includes(name)) throw new Error(`There is no settings profile ${name}`)
    const next = { ...this.#defaults, ...this.#read(name) }
    const changed: Record<string, string | null> = Object.fromEntries([...this.#values.keys()].filter((k) => !(k in next)).map((k) => [k, null]))
    this.#use(name)
    this.set({ ...changed, ...next })
  }
  /** Every setting of this profile back to its default; the file as it was is kept as .bak. */
  reset(): void {
    const file = this.#file(this.#profile)
    if (existsSync(file)) copyFileSync(file, `${file}.bak`)
    this.set({ ...Object.fromEntries([...this.#values.keys()].map((k) => [k, null])), ...this.#defaults })
  }
  #use(name: string): void {
    this.#profile = name
    mkdirSync(dirname(this.#first), { recursive: true })
    writeFileSync(this.#profileFile, name)
  }

  /** A whole new file put in the old one's place, so a crash or a full disk leaves one or the other. */
  #save(): void {
    const file = this.#file(this.#profile)
    const temp = `${file}.tmp`
    mkdirSync(dirname(file), { recursive: true })
    const fd = openSync(temp, 'w')
    try {
      writeSync(fd, JSON.stringify(this.all(), null, 1))
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, file)
  }
}
