/** The settings, under Titan Planner's keys, in the browser's local storage: one entry for each profile. As the desktop app's main/settings.ts. */
type Listener = (changed: Record<string, string | null>) => void
const first = 'Default', prefix = 'tgcs:settings', current = 'tgcs:profile'
const keyOf = (profile: string): string => (profile === first ? prefix : `${prefix}:${profile}`)

export class Settings {
  readonly #store: Storage
  readonly #listeners = new Set<Listener>()
  #profile: string
  #values: Map<string, string>

  constructor(store: Storage) {
    this.#store = store
    const name = store.getItem(current) ?? first
    this.#profile = store.getItem(keyOf(name)) === null ? first : name
    this.#values = this.#read(this.#profile)
  }
  #read(profile: string): Map<string, string> {
    const text = this.#store.getItem(keyOf(profile))
    if (text === null) return new Map()
    try {
      return new Map(Object.entries(JSON.parse(text) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'))
    } catch (e) {
      console.error(`The settings could not be read; they are kept as ${keyOf(profile)}.bad`, e)
      this.#store.setItem(`${keyOf(profile)}.bad`, text)
      return new Map()
    }
  }
  #save(): void { this.#store.setItem(keyOf(this.#profile), JSON.stringify(this.all())) }
  #tell(changed: [string, string | null][]): void {
    if (changed.length) for (const cb of this.#listeners) cb(Object.fromEntries(changed))
  }
  #replace(next: Map<string, string>): [string, string | null][] {
    const before = this.#values
    this.#values = next
    return [...[...before.keys()].filter((k) => !next.has(k)).map((k): [string, null] => [k, null]), ...[...next].filter(([k, v]) => before.get(k) !== v)]
  }

  all(): Record<string, string> { return Object.fromEntries([...this.#values].sort(([a], [b]) => (a < b ? -1 : 1))) }
  get(key: string): string | undefined { return this.#values.get(key) }
  set(values: Record<string, string | null>): void {
    const changed = Object.entries(values).filter(([k, v]) => (this.#values.get(k) ?? null) !== v)
    if (!changed.length) return
    for (const [k, v] of changed) {
      if (v === null) this.#values.delete(k)
      else this.#values.set(k, v)
    }
    this.#save()
    this.#tell(changed)
  }
  onChange(cb: Listener): void { this.#listeners.add(cb) }
  /** Another tab has written to the store. */
  changedElsewhere(key: string | null): void {
    if (key === null || key === keyOf(this.#profile)) this.#tell(this.#replace(this.#read(this.#profile)))
  }

  get profile(): string { return this.#profile }
  profiles(): string[] {
    const names = Array.from({ length: this.#store.length }, (_, i) => this.#store.key(i)!).flatMap((k) => /^tgcs:settings:(\w+)$/.exec(k)?.[1] ?? [])
    return [first, ...names.sort((a, b) => a.localeCompare(b))]
  }
  saveAs(name: string): void {
    if (!/^[A-Za-z0-9_]{1,20}$/.test(name)) throw new Error('Configuration name can only contain letters (A-Z), numbers (0-9), and underscores.')
    this.#profile = this.profiles().find((p) => p.toLowerCase() === name.toLowerCase()) ?? name
    this.#store.setItem(current, this.#profile)
    this.#save()
  }
  load(name: string): void {
    if (!this.profiles().includes(name)) throw new Error(`There is no settings profile ${name}`)
    this.#profile = name
    this.#store.setItem(current, name)
    this.#tell(this.#replace(this.#read(name)))
  }
  reset(): void {
    const changed = this.#replace(new Map())
    this.#save()
    this.#tell(changed)
  }
}
