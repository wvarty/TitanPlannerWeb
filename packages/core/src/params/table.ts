/**
 * The Full Parameter List: the vehicle's parameters with what was changed here and not written yet, and which of them
 * show. TP GCSViews/ConfigurationView/ConfigRawParams.cs.
 */
import { Emitter } from '../util/event.ts'
import { listChoices } from './choices.ts'
import { evaluate } from './expression.ts'
import { formatParam, hasIssues, sameParamValue, sortParamFile, writeParamFile, type SortedFile } from './files.ts'
import { choicesOf, type ParamMeta } from './metadata.ts'
import { compareNatural, paramTree, writeOrder, type ParamNode } from './names.ts'
import type { Param, ParamList } from './param.ts'

export interface ParamRow {
  readonly name: string
  /** As it will be written: the change where there is one */
  readonly value: number
  readonly text: string
  /** undefined where the vehicle didn't say */
  readonly defaultText: string | undefined
  readonly type: number
  readonly favorite: boolean
  /** 'failed': changed, and the vehicle didn't take it */
  readonly state: 'same' | 'changed' | 'failed'
  readonly meta: ParamMeta | undefined
}
export interface ParamFilter {
  /** Two letters or more; * is anything, and the rest a regular expression. A single letter leaves it as it was. */
  search: string
  /** A group of the tree: its text, or '' for all */
  group: string
  /** Only what was changed here, whatever the search */
  modified: boolean
  /** Only what isn't at its default, whatever the search */
  nonDefault: boolean
}
/** 'not a number' leaves the value as it was; 'read-only' too; 'out of range' does unless it is accepted. */
export type SetResult = 'ok' | 'not a number' | 'read-only' | 'out of range'
/** What to do with a loaded file's values that aren't simply changes; all as TP's dialog has them ticked. */
export interface LoadChoices {
  /** Leave the vehicle's calibration as it is */
  skipCalibration: boolean
  loadOutOfRange: boolean
  /** Write those the vehicle doesn't list, by name */
  writeMissing: boolean
  /** Whether the vehicle takes one by name at all: ArduPilot does */
  byName: boolean
}
export interface WritePlan {
  /** To write in this order, */
  first: [name: string, value: number][]
  /** then these by name, with writeByName, */
  byName: ReadonlyMap<string, number>
  /** and the system ID last: the vehicle no longer answers to the old one after it. */
  systemIds: [name: string, value: number][]
}

export class ParamTable {
  #params: ParamList
  #meta: (name: string) => ParamMeta | undefined
  #changes = new Map<string, number>()
  #failed = new Set<string>()
  #missing = new Map<string, number>()
  #favorites: ReadonlySet<string>
  #filter: ParamFilter = { search: '', group: '', modified: false, nonDefault: false }
  #changed = new Emitter<void>()
  readonly onChange = this.#changed.event

  constructor(params: ParamList, meta: (name: string) => ParamMeta | undefined = () => undefined, favorites: Iterable<string> = []) {
    this.#params = params
    this.#meta = meta
    this.#favorites = new Set(favorites)
  }
  get changes(): ReadonlyMap<string, number> {
    return this.#changes
  }
  /** TP's setting fav_params */
  get favorites(): ReadonlySet<string> {
    return this.#favorites
  }
  /** Whether any has a default, without which there is neither the column nor the filter. */
  get hasDefaults(): boolean {
    return [...this.#params].some((p) => p.defaultValue !== undefined)
  }
  get tree(): ParamNode {
    return paramTree([...this.#params].map((p) => p.name))
  }
  row(name: string): ParamRow | undefined {
    const p = this.#params.get(name)
    return p && this.#row(p)
  }
  #row(p: Param): ParamRow {
    const value = this.#changes.get(p.name) ?? p.value
    return {
      name: p.name, value, type: p.type, text: formatParam(value, p.type),
      defaultText: p.defaultValue === undefined ? undefined : formatParam(p.defaultValue, p.type),
      favorite: this.#favorites.has(p.name),
      state: this.#failed.has(p.name) ? 'failed' : this.#changes.has(p.name) ? 'changed' : 'same',
      meta: this.#meta(p.name),
    }
  }
  /** Those that show, by name with the favorites first. */
  rows(filter: Partial<ParamFilter> = {}): ParamRow[] {
    const next = { ...this.#filter, ...filter }
    if (next.search.length === 1) next.search = this.#filter.search
    this.#filter = next
    const { group, search, modified, nonDefault } = next
    const all = [...this.#params].map((p) => this.#row(p))
    let shown: (r: ParamRow) => boolean
    if (nonDefault) shown = (r) => r.defaultText !== r.text
    else if (modified) shown = (r) => r.state !== 'same'
    else {
      const matches = search ? matcher(search) : () => true
      shown = (r) => (group === '' || r.name === group || r.name.startsWith(`${group}_`))
        && (search === '' || [r.name, r.text, r.defaultText ?? 'NaN', r.meta?.units, optionsText(r.meta), r.meta?.description].some((t) => t !== undefined && matches(t)))
    }
    return all.filter(shown).sort((a, b) => Number(b.favorite) - Number(a.favorite) || compareNatural(a.name, b.name))
  }
  setFavorite(name: string, favorite: boolean): void {
    const next = new Set(this.#favorites)
    if (favorite) next.add(name)
    else next.delete(name)
    this.#favorites = next
    this.#changed.emit()
  }

  // ---- changes ----

  /** What was typed for one: a number, or a sum. Nothing is sent before Write Params. */
  setText(name: string, text: string, acceptOutOfRange = false): SetResult {
    let value = evaluate(text)
    // a servo's direction before it was RCn_REVERSED: 0 isn't one
    if (value === 0 && /^(RC|HS).*_REV$/.test(name)) value = -1
    return this.set(name, value, acceptOutOfRange)
  }
  set(name: string, value: number, acceptOutOfRange = false): SetResult {
    if (!Number.isFinite(value)) return 'not a number'
    const meta = this.#meta(name)
    if (meta?.readOnly) return 'read-only'
    if (!acceptOutOfRange && meta?.range && (value > meta.range.max || value < meta.range.min)) return 'out of range'
    this.#put(name, value)
    this.#changed.emit()
    return 'ok'
  }
  // one set back to what the vehicle has is no change
  #put(name: string, value: number): void {
    const p = this.#params.get(name)
    this.#failed.delete(name)
    if (p && sameParamValue(p.value, value, p.type)) this.#changes.delete(name)
    else this.#changes.set(name, value)
  }
  revert(name?: string): void {
    for (const map of [this.#changes, this.#failed]) {
      if (name === undefined) map.clear()
      else map.delete(name)
    }
    if (name === undefined) this.#missing.clear()
    this.#changed.emit()
  }
  /** After the vehicle's own values changed: what it has by now is no change any more, nor is one it no longer lists. */
  refreshed(): void {
    for (const [name, value] of this.#changes) {
      const p = this.#params.get(name)
      if (p ? !sameParamValue(p.value, value, p.type) : this.#params.size === 0) continue
      this.#changes.delete(name)
      this.#failed.delete(name)
    }
    this.#changed.emit()
  }

  // ---- files ----

  /** A file's values against the table's, for what `apply` is to be told. */
  sortFile(file: ReadonlyMap<string, number>): SortedFile {
    return sortParamFile(file, { current: (n) => this.row(n), isReadOnly: (n) => this.#meta(n)?.readOnly ?? false, range: (n) => this.#meta(n)?.range })
  }
  /** Has a sorted file's values be changes. Without `choices`, as where the dialog was closed, only the plain ones. */
  applyFile(sorted: SortedFile, choices?: LoadChoices): void {
    for (const [name, value] of sorted.load) this.#put(name, value)
    if (choices && hasIssues(sorted)) {
      if (!choices.skipCalibration)
        for (const [name, value] of sorted.own) {
          if (!sorted.ownMissing.has(name)) this.#put(name, value)
          else if (choices.byName) this.#missing.set(name, value)
        }
      if (choices.loadOutOfRange) for (const p of sorted.outOfRange) this.#put(p.name, p.value)
      if (choices.byName && choices.writeMissing) for (const [name, value] of sorted.missing) this.#missing.set(name, value)
    }
    this.#changed.emit()
  }
  /** The values as the table has them, changes too: the Save button. */
  toFile(): string {
    return writeParamFile([...this.#params].map((p) => {
      const r = this.#row(p)
      return [r.name, Number(r.text)] as const
    }))
  }

  // ---- writing ----

  get writePlan(): WritePlan {
    const { first, systemIds } = writeOrder(this.#changes.keys())
    const withValue = (names: string[]) => names.map((n): [string, number] => [n, this.#changes.get(n)!])
    return { first: withValue(first), byName: new Map(this.#missing), systemIds: withValue(systemIds) }
  }
  /** The vehicle took one, or didn't: that one stays changed, to be written again. */
  written(name: string, ok: boolean): void {
    if (ok) {
      this.#changes.delete(name)
      this.#failed.delete(name)
    } else this.#failed.add(name)
    this.#changed.emit()
  }
  /** The ones by name were sent, whatever became of them. */
  writtenByName(): void {
    this.#missing.clear()
  }
  /** Whether any of them takes a reboot. */
  needsReboot(names: Iterable<string>): boolean {
    return [...names].some((n) => this.#meta(n)?.rebootRequired)
  }
}

/** The Options column: the range, then the options or bits a line each. */
export function optionsText(meta: ParamMeta | undefined): string {
  const choices = choicesOf(meta)
  return meta ? `${meta.rangeText}\n${choices ? listChoices(choices).replaceAll(', ', '\n') : ''}`.trim() : ''
}
function matcher(search: string): (text: string) => boolean {
  const pattern = search.replaceAll('*', '.*').replaceAll('..*', '.*')
  let regex: RegExp
  try {
    regex = new RegExp(pattern, 'is')
  } catch {
    // part way through typing one
    regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'is')
  }
  return (text) => regex.test(text)
}
