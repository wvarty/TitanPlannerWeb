import type { Plugin } from '../api.ts'

/** How old what the vehicle says is, by its clock and ours: SYSTEM_TIME ties the time since boot to the clock. TP example5-latencytracker.cs. */
export class Latency {
  readonly #offsets: number[] = []
  #boot = 0
  systemTime(unixMs: number, bootMs: number): void {
    if (!unixMs || !bootMs) return
    this.#offsets.push(unixMs - bootMs)
    if (this.#offsets.length > 20) this.#offsets.shift()
    this.#boot = bootMs
  }
  boot(ms: number): void { this.#boot = ms }
  /** seconds; undefined before a SYSTEM_TIME */
  at(now: number): number | undefined {
    const n = this.#offsets.length
    return n ? (now - this.#boot - this.#offsets.reduce((a, b) => a + b, 0) / n) / 1000 : undefined
  }
  clear(): void { this.#offsets.length = 0 }
}
export const latencyColor = (s: number): string => (s < 0.35 ? '#37C871' : s < 0.5 ? '#F5C542' : '#FF5A52')

export const manifest = { name: 'Latency Tracker', version: '0.1', author: 'Michael Oborne', permissions: ['vehicle.read' as const], settings: [] }
export const plugin: Plugin = {
  loaded(host) {
    const l = new Latency()
    host.onVehicle(() => { l.clear() })
    host.mavlink.subscribe(['SYSTEM_TIME', 'GLOBAL_POSITION_INT', 'LOCAL_POSITION_NED', 'TIMESYNC'], ({ name, vehicle, data }) => {
      if (vehicle.key !== host.vehicle?.key) return
      if (name === 'SYSTEM_TIME') l.systemTime(Number(data['time_unix_usec']) / 1000, Number(data['time_boot_ms']))
      else if (name !== 'TIMESYNC') l.boot(Number(data['time_boot_ms']))
      else if (Number(data['ts1'])) l.boot(Number(data['ts1']) / 1e6)
    })
    host.hud.onPaint((ctx, width) => {
      const s = l.at(Date.now())
      if (s === undefined) return
      ctx.fillStyle = latencyColor(s)
      ctx.beginPath()
      ctx.roundRect(width / 2 + 60, 36, 58, 22, 4)
      ctx.fill()
      ctx.fillStyle = '#000'
      ctx.font = '600 14px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(s.toFixed(3), width / 2 + 89, 52)
    })
  },
}
