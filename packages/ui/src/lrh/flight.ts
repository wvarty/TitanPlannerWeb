/** The selected vehicle, four times a second while the window is open. TP Controls/LRHDashboard.cs Sample. */
import { useEffect, useState } from 'react'
import { PpsDelta } from '@tgcs/core/lrh/delta.ts'
import type { Pps } from '@tgcs/core/lrh/pps.ts'
import { estimateRange, WINDOW, type FlightSample, type RangeEstimate } from '@tgcs/core/lrh/range.ts'
import { PackResistance } from '@tgcs/core/lrh/resistance.ts'
import { readField, readParam, useLinks, useVehicles } from '../stores/index.ts'

const EVERY = 250
export const series = ['volts', 'amps', 'watts', 'range', 'home', 'whPerKm', 'mahPerKm', 'down', 'up', 'rssi', 'remrssi'] as const
export type SeriesName = (typeof series)[number]
export interface Point { t: number; v: number }

export class LiveFlight {
  readonly delta = new PpsDelta()
  readonly resistance = new PackResistance()
  readonly points: Record<SeriesName, Point[]> = Object.fromEntries(series.map((n) => [n, []])) as unknown as Record<SeriesName, Point[]>
  estimate: RangeEstimate | undefined
  connected = false
  t = 0
  quality = 0
  #flight: FlightSample[] = []
  #key: string | undefined
  #packets: { t: number; down: number; up: number; rate: { down: number; up: number } } | undefined

  #put(name: SeriesName, v: number): void {
    const list = this.points[name]
    if (Number.isFinite(v)) list.push({ t: this.t, v })
    while (list[0] && list[0].t < this.t - WINDOW) list.shift()
  }
  /** what was flown before, of another vehicle or before the link went, says nothing of now */
  #forget(): void {
    this.#flight = []
    this.#packets = undefined
    this.estimate = undefined
    this.delta.clear()
    this.resistance.clear()
  }
  sample(t: number, pps: Pps | undefined): void {
    this.t = t
    const key = useVehicles.getState().selected
    const link = key === undefined ? undefined : Object.values(useLinks.getState().links).find((l) => l.vehicles.includes(key))
    this.connected = link?.state === 'open'
    if (key !== this.#key) for (const name of series) this.points[name].length = 0
    if (!this.connected || key !== this.#key) this.#forget()
    this.#key = key
    if (!this.connected || !link) {
      for (const name of series) this.#put(name, NaN)
      return
    }
    const n = (name: string) => readField(name, key) ?? 0
    const volts = n('battery_voltage'), amps = n('current'), watts = n('watts'), speed = n('groundspeed'), home = n('DistToHome')
    this.#flight.push({ t, amps, speed })
    while (this.#flight[0]!.t < t - WINDOW) this.#flight.shift()
    this.estimate = estimateRange(this.#flight, { capacity: readParam('BATT_CAPACITY', key)?.value ?? 0, usedMah: n('battery_usedmah'), remaining: n('battery_remaining') }, home)
    this.quality = n('linkqualitygcs')

    // the counts come every second or so
    const down = link.packetsIn, up = link.packetsOut ?? 0
    const p = this.#packets
    if (!p) this.#packets = { t, down, up, rate: { down: NaN, up: NaN } }
    else if (t - p.t >= 1) this.#packets = { t, down, up, rate: { down: Math.max(0, down - p.down) / (t - p.t), up: Math.max(0, up - p.up) / (t - p.t) } }

    this.#put('volts', volts)
    this.#put('amps', amps)
    this.#put('watts', watts)
    this.#put('range', this.estimate?.rangeKm ?? NaN)
    this.#put('home', home / 1000)
    this.#put('whPerKm', speed > 1 ? n('battery_whperkm') : NaN)
    this.#put('mahPerKm', speed > 1 ? n('battery_mahperkm') : NaN)
    this.#put('down', this.#packets!.rate.down)
    this.#put('up', this.#packets!.rate.up)
    this.#put('rssi', n('rssi'))
    this.#put('remrssi', n('remrssi'))

    this.resistance.add(t, volts, amps)
    this.delta.add({
      t, armed: readField<boolean>('armed', key) ?? false, airspeed: n('airspeed'), climbRate: n('climbrate'), roll: n('roll'), pitch: n('pitch'), watts, volts,
      throttle: n('ch3percent'), groundWhPerKm: n('battery_whperkm'), rpm: n('esc1_rpm') > 0 ? n('esc1_rpm') : n('rpm1'),
    }, pps)
  }
}
/** A new number with every sample, for the views to draw again. */
export function useLive(pps: Pps | undefined): LiveFlight {
  const [live] = useState(() => new LiveFlight())
  const [, draw] = useState(0)
  useEffect(() => {
    const run = () => {
      live.sample(performance.now() / 1000, pps)
      draw((i) => i + 1)
    }
    run()
    const timer = setInterval(run, EVERY)
    return () => clearInterval(timer)
  }, [live, pps])
  return live
}
export const mean = (p: readonly Point[]): number => (p.length ? p.reduce((s, q) => s + q.v, 0) / p.length : NaN)
/** The axis of a chart: at least `span` high, from 0 when asked, with some room. TP TrendChart. */
export function axisOf(lists: readonly (readonly Point[])[], span: number, fromZero: boolean): [low: number, high: number] | undefined {
  let low = Infinity, high = -Infinity
  for (const list of lists) for (const { v } of list) [low, high] = [Math.min(low, v), Math.max(high, v)]
  if (low > high) return undefined
  if (fromZero) low = Math.min(0, low)
  if (high - low < span) [low, high] = fromZero ? [low, low + span] : [(low + high - span) / 2, (low + high + span) / 2]
  const pad = (high - low) * 0.08
  return [fromZero && low === 0 ? 0 : low - pad, high + pad]
}
