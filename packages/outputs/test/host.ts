import { Emitter } from '@tgcs/core/util/event.ts'
import type { HostContext } from '@tgcs/core/host/feature.ts'

export const rest = { signal: new AbortController().signal, progress: () => {} }
export const until = async (f: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() > end) throw new Error(`Not within ${ms} ms: ${f.toString()}`)
    await new Promise((r) => setTimeout(r, 20))
  }
}
/** A link with one vehicle, as far as the outputs use it. */
export function host(state: Record<string, unknown> = {}) {
  const raw = new Emitter<Uint8Array>(), closed = new Emitter<void>()
  const toVehicle: string[] = [], events: [string, unknown][] = []
  const v = {
    sysid: 1, compid: 1, apname: 3, firmware: 'ArduCopter2', lastValidPacket: Date.now(), lastFrames: new Map(), mission: new Map(), packetsNotLost: 5, guided: undefined,
    state: { lat: -35.36, lng: 149.16, alt: 10, altasl: 594, mode: 'Guided', yaw: 0, roll: 1, pitch: 2, groundspeed: 5, groundcourse: 0, gpsstatus: 3, satcount: 10, gpshdop: 1, gpsh_acc: 1, gpsv_acc: 1, linkqualitygcs: 99, verticalspeed: 0, press_temp: 20, mx: 1, my: 2, mz: 3, HomeLocation: { lat: 0, lng: 0, alt: 0 }, ...state },
  }
  const cleanups: (() => void)[] = []
  const link = {
    id: 'test', isOpen: true, readOnly: false, playback: undefined, packetsOut: 3, vehicles: new Map([['1/1', v]]), visibleVehicles: [v],
    onRaw: raw.event, onClosed: closed.event, onFrame: () => () => {}, sendRaw: (b: Uint8Array) => { toVehicle.push(Buffer.from(b).toString()) },
    send: (name: string, data: Record<string, unknown>) => { events.push([name, data]) }, clock: Date.now,
  }
  const ctx = {
    config: { authKeys: [] }, links: () => [link], selected: () => [link, v], at: () => [link, v], logDir: () => undefined, emit: (e: string, d: unknown) => { events.push([e, d]) },
    onLink: (cb: (l: unknown) => void | (() => void)) => { const c = cb(link); if (c) cleanups.push(c) },
  } as unknown as HostContext
  return {
    ctx, v, link, toVehicle, events, fromVehicle: (s: string) => { raw.emit(new TextEncoder().encode(s)) },
    close: () => {
      link.isOpen = false
      for (const c of cleanups) c()
    },
    last: <T>(e: string) => events.findLast(([n]) => n === e)?.[1] as T,
  }
}
