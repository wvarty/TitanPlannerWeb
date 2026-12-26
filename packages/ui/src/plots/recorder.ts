/** Status values read 20 times a second, for the graphs of them. TP MAVLinkFieldGraph.cs SampleStatus. */
import { plotValue } from '@tgcs/core/plots/multi-plot.ts'
import { onSettings, readSetting } from '../stores/settings.ts'
import { fastRef, readField, readUnits, useVehicles } from '../stores/index.ts'
import { DEFAULT_POINTS, keptPoints, type Sample } from '../fly/inspector/graph.ts'

const EVERY = 50
/** Readings of several values at the same moments. One followed later has gaps before it. */
export class Recorder {
  readonly times: number[] = []
  readonly #values = new Map<string, { users: number; list: number[] }>()
  #capacity: number
  constructor(capacity: number) { this.#capacity = capacity }
  set capacity(n: number) {
    this.#capacity = n
    this.#trim(0)
  }
  get names(): string[] { return [...this.#values.keys()] }
  follow(name: string): () => void {
    const v = this.#values.get(name) ?? { users: 0, list: this.times.map(() => NaN) }
    v.users++
    this.#values.set(name, v)
    let on = true
    return () => {
      if (on && --v.users === 0) this.#values.delete(name)
      on = false
    }
  }
  clear(): void {
    this.times.length = 0
    for (const v of this.#values.values()) v.list.length = 0
  }
  /** Nothing is kept of a moment when none could be read. */
  add(time: number, read: (name: string) => number): void {
    const now = this.names.map(read)
    if (!now.some(Number.isFinite)) return
    this.times.push(time)
    let i = 0
    for (const v of this.#values.values()) v.list.push(now[i++]!)
    this.#trim(0.1)
  }
  /** With some slack, as taking from the front moves the whole list. */
  #trim(slack: number): void {
    const over = this.times.length - this.#capacity
    if (over <= this.#capacity * slack) return
    this.times.splice(0, over)
    for (const v of this.#values.values()) v.list.splice(0, over)
  }
  /** The last so many moments at which any of these had a reading, a value for each name. */
  last(names: readonly string[], count: number): Sample[] {
    const lists = names.map((n) => this.#values.get(n)?.list)
    const samples: Sample[] = []
    for (let i = Math.max(0, this.times.length - count); i < this.times.length; i++) {
      const values = lists.map((l) => l?.[i] ?? NaN)
      if (samples.length || values.some(Number.isFinite)) samples.push({ time: this.times[i]!, values })
    }
    return samples
  }
}
const points = () => keptPoints(readSetting('MAVLinkInspector_GraphPoints', DEFAULT_POINTS))
export const recorder = new Recorder(DEFAULT_POINTS)

let timer: ReturnType<typeof setInterval> | undefined
let vehicle: string | undefined
let offSettings: (() => void) | undefined
function tick(): void {
  const { selected } = useVehicles.getState()
  // what another vehicle did is no part of this one's line
  if (selected !== vehicle) recorder.clear()
  vehicle = selected
  if (selected === undefined) return
  const units = readUnits(), fast = fastRef(selected).current as Record<string, unknown> | undefined
  recorder.add(Date.now(), (name) => plotValue(name, fast?.[name] ?? readField<unknown>(name, selected), units))
}
/** Records the values of the selected vehicle until the returned function is called. */
export function followStatus(names: readonly string[]): () => void {
  const offs = names.map((n) => recorder.follow(n))
  if (names.length && !timer) {
    recorder.capacity = points()
    offSettings = onSettings(() => { recorder.capacity = points() })
    timer = setInterval(tick, EVERY)
  }
  return () => {
    offs.forEach((f) => f())
    if (recorder.names.length || !timer) return
    clearInterval(timer)
    timer = undefined
    offSettings?.()
    recorder.clear()
  }
}
