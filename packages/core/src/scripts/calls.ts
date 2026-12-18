/** What a script's cs, MAV and Script do. The script waits for each answer. TP Script.cs, MAVLinkInterface.cs; the Python side is python.ts. */
import type { ScriptAsks } from '../api/scripts.ts'
import type { HostContext } from '../host/feature.ts'
import { arm, doCommand, doCommandInt, getHome, guidedTo, setAlt, setMode, setWPCurrent } from '../link/commands.ts'
import { itemFromWire, LinkError, type Link } from '../link/link.ts'
import { resultName, setCount, setItem } from '../link/missions.ts'
import { loadParams, readParam, writeParam } from '../link/params.ts'
import type { Vehicle } from '../link/vehicle.ts'
import * as enums from '../mavlink/generated/enums.ts'
import { allMessages, messageById, messageByName } from '../mavlink/payload.ts'
import type { MissionItem } from '../mission/item.ts'
import { fieldInfo } from '../state/field-info.ts'
import { unitMultiplier, type DisplayUnits } from '../util/units.ts'

/** A packet for a script that subscribed: `sub` 0 is OnPacketReceived. */
export interface ScriptEvent { sub: number; msgid: number; name: string; sysid: number; compid: number; data: Record<string, unknown> }
/** one that never sleeps must not fill the memory with packets it never takes */
const MAX_EVENTS = 1000

/** What sends takes the call's signal: after Abort nothing is tried again, as an arm would be 30 s later. */
export class ScriptCalls {
  readonly events: ScriptEvent[] = []
  /** a packet came: ends a sleep, so that the script's handler is called */
  onEvent: (() => void) | undefined
  readonly #ctx: HostContext
  readonly #at: [Link, Vehicle] | undefined
  readonly #units: DisplayUnits
  readonly #asks: (a: ScriptAsks) => void
  readonly #offs = new Map<number, () => void>()
  readonly #rc: Record<string, number> = {}
  #next = 1
  /** Clear() hides what came before from this script only */
  #cleared = 0

  constructor(ctx: HostContext, vehicle: string | undefined, units: DisplayUnits, asks: (a: ScriptAsks) => void) {
    this.#ctx = ctx
    this.#at = vehicle === undefined ? undefined : ctx.at(vehicle)
    this.#units = units
    this.#asks = asks
  }
  stop(): void {
    for (const off of this.#offs.values()) off()
    this.#offs.clear()
    this.events.length = 0
  }
  #need(): [Link, Vehicle] {
    if (!this.#at) throw new LinkError('No vehicle is connected')
    if (!this.#at[0].isOpen) throw new LinkError('The connection is closed')
    return this.#at
  }
  #messages() {
    return this.#at?.[1].messages.filter((m) => m.time >= this.#cleared) ?? []
  }
  #push(e: ScriptEvent): void {
    if (this.events.length < MAX_EVENTS) this.events.push(e)
    this.onEvent?.()
  }

  async call(op: string, args: readonly unknown[], signal: AbortSignal): Promise<unknown> {
    const f = Object.hasOwn(this.#ops, op) ? this.#ops[op] : undefined
    if (!f) throw new Error(`Scripts have no ${op}`)
    return f(args, signal)
  }

  // the arguments are what python.ts sends, which has checked their number
  readonly #ops: Record<string, (a: readonly unknown[], signal: AbortSignal) => unknown> = {
    // in the settings' units, as TP's CurrentState has them
    cs: ([name]) => {
      const key = String(name)
      const info = Object.hasOwn(fieldInfo, key) ? fieldInfo[key]! : undefined
      const value = (this.#at?.[1].state as unknown as Record<string, unknown> | undefined)?.[key]
      if (typeof value === 'function' || (value === undefined && !info)) throw new Error(`cs has no ${key}`)
      if (value === undefined) return info!.type === 'string' ? '' : info!.type === 'bool' ? false : 0
      return typeof value === 'number' && info ? value * unitMultiplier(this.#units, info.unit) : value
    },
    csNames: () => Object.keys(fieldInfo),
    csSet: ([name, value]) => {
      const key = String(name)
      const channel = /^rcoverridech(\d+)$/.exec(key)?.[1]
      if (channel) this.#rc[`chan${channel}_raw`] = Number(value)
      const [, v] = this.#need()
      if (!Object.hasOwn(fieldInfo, key)) throw new Error(`cs has no ${key}`)
      Object.assign(v.state, { [key]: typeof value === 'number' ? value / unitMultiplier(this.#units, fieldInfo[key]!.unit) : value })
    },
    messages: () => this.#messages().map((m) => m.text),
    clearMessages: () => { this.#cleared = Date.now() },
    // TP Script.WaitFor
    waitFor: async ([text, ms], signal) => {
      const end = Date.now() + Number(ms)
      for (;;) {
        if (this.#messages().some((m) => m.text.includes(String(text)))) return true
        if (Date.now() >= end || signal.aborted) return false
        await new Promise<void>((r) => { setTimeout(r, 5) })
      }
    },
    vehicle: () => (this.#at ? { sysid: this.#at[1].sysid, compid: this.#at[1].compid, open: this.#at[0].isOpen } : { sysid: 0, compid: 0, open: false }),

    param: ([name]) => this.#at?.[1].params.get(String(name))?.value ?? null,
    readParam: async ([name], signal) => (await readParam(...this.#need(), String(name), signal)).value,
    setParam: async ([name, value, force], signal) => {
      const [link, v] = this.#need()
      // TP setParamAsync: one the vehicle does not have is only refused
      if (v.params.get(String(name)) === undefined) return false
      await writeParam(link, v, String(name), Number(value), force === true, signal)
      return true
    },
    params: async (_, signal) => {
      const [link, v] = this.#need()
      return Object.fromEntries((await loadParams(link, v, signal)).map((p) => [p.name, p.value]))
    },
    setMode: async ([mode]) => (await setMode(...this.#need(), String(mode))).outcome === 'accepted',
    arm: async ([on, force], signal) => (await arm(...this.#need(), on === true, force === true, signal)).outcome === 'accepted',
    command: async ([command, p, requireAck], signal) => {
      const r = await doCommand(...this.#need(), Number(command), p as number[], { requireAck: requireAck !== false, signal })
      return r.outcome === 'accepted' || r.outcome === 'sent'
    },
    commandInt: async ([command, frame, p, x, y, z], signal) =>
      (await doCommandInt(...this.#need(), { command: Number(command), frame: Number(frame), params: p as number[], x: Number(x), y: Number(y), z: Number(z) }, signal)).outcome === 'accepted',
    home: (_, signal) => getHome(...this.#need(), signal),
    setAlt: async ([alt], signal) => (await setAlt(...this.#need(), Number(alt), signal)).outcome === 'accepted',
    guided: ([item], signal) => {
      const { lat, lng, alt, frame } = item as MissionItem
      return guidedTo(...this.#need(), { lat, lng, alt, frame }, signal)
    },
    setCurrent: async ([seq], signal) => (await setWPCurrent(...this.#need(), Number(seq), signal)).outcome === 'accepted',
    count: (_, signal) => {
      const [link, v] = this.#need()
      return link.request<number>({
        what: 'mission count', timeout: 700, retries: 6, signal,
        send: () => link.send('MISSION_REQUEST_LIST', { target_system: v.sysid, target_component: v.compid, mission_type: 0 }, v),
        expect: (done) => [link.subscribe('MISSION_COUNT', v, (d) => { if (d.mission_type === 0) done(d.count) })],
      })
    },
    item: ([seq], signal) => {
      const [link, v] = this.#need()
      const n = Number(seq)
      return link.request<MissionItem>({
        what: `mission item ${n}`, timeout: 1500, retries: 5, signal,
        send: () => link.send('MISSION_REQUEST_INT', { target_system: v.sysid, target_component: v.compid, seq: n, mission_type: 0 }, v),
        expect: (done) => [
          link.subscribe('MISSION_ITEM_INT', v, (d) => { if (d.seq === n && d.mission_type === 0) done(itemFromWire(d, true)) }),
          link.subscribe('MISSION_ITEM', v, (d) => { if (d.seq === n && d.mission_type === 0) done(itemFromWire(d, false)) }),
        ],
      })
    },
    setCount: async ([count], signal) => {
      const r = await setCount(...this.#need(), 0, Number(count), signal)
      if (r !== undefined && r !== 0) throw new LinkError(`The vehicle refused the mission: ${resultName(r)}`)
    },
    setItem: async ([item, seq, current], signal) => resultName(await setItem(...this.#need(), item as MissionItem, Number(seq), 0, { int: true, current: Number(current), signal })),
    ack: () => {
      const [link, v] = this.#need()
      link.send('MISSION_ACK', { target_system: v.sysid, target_component: v.compid, type: 0, mission_type: 0 }, v)
    },
    // TP Script.SendRC: the other channels keep what earlier calls gave them, 0 (the receiver's own) before
    rc: async ([channel, pwm, now], signal) => {
      const [link, v] = this.#need()
      const n = Number(channel)
      if (!(n >= 1 && n <= 8)) return false
      this.#rc[`chan${n}_raw`] = Number(pwm)
      Object.assign(v.state, { [`rcoverridech${n}`]: Number(pwm) })
      if (now !== true) return true
      for (let i = 0; i < 2 && !signal.aborted; i++) {
        link.send('RC_CHANNELS_OVERRIDE', { target_system: v.sysid, target_component: v.compid, ...this.#rc }, v)
        await new Promise<void>((r) => { setTimeout(r, 20) })
      }
      return true
    },
    send: ([name, values]) => {
      const [link, v] = this.#need()
      const def = typeof name === 'number' ? messageById(name) : messageByName(String(name).toUpperCase())
      if (!def) throw new Error(`There is no message ${String(name)}`)
      return link.send(def.name, values as Record<string, never>, v)
    },
    write: ([bytes]) => { this.#need()[0].sendRaw(Uint8Array.from(bytes as number[])) },
    subscribe: ([msgid]) => {
      const [link, v] = this.#need()
      const def = messageById(Number(msgid))
      if (!def) throw new Error(`There is no message ${String(msgid)}`)
      const sub = this.#next++
      this.#offs.set(sub, link.subscribe(def.name, v, (data, f) => { this.#push({ sub, msgid: def.id, name: def.name, sysid: f.sysid, compid: f.compid, data: data as unknown as Record<string, unknown> }) }))
      return sub
    },
    unsubscribe: ([sub]) => {
      this.#offs.get(Number(sub))?.()
      this.#offs.delete(Number(sub))
    },
    // MAV.OnPacketReceived
    everything: () => {
      if (this.#offs.has(0)) return
      const [link, mine] = this.#need()
      this.#offs.set(0, link.onFrame(({ frame, vehicle }) => {
        const def = messageById(frame.msgid)
        if (def && vehicle === mine) this.#push({ sub: 0, msgid: def.id, name: def.name, sysid: frame.sysid, compid: frame.compid, data: frame.data as Record<string, unknown> })
      }))
    },
    enum: ([name]) => {
      if (name === 'MAVLINK_MSG_ID') return Object.fromEntries(allMessages().map((m) => [m.name, m.id]))
      return (enums as Record<string, unknown>)[String(name)] ?? null
    },
    /** a message's fields with what they hold before they are set */
    fields: ([name]) => {
      const def = messageByName(String(name).toUpperCase())
      return def ? Object.fromEntries(def.fields.map((f) => [f.name, f.type === 'char' ? '' : f.array ? Array<number>(f.array).fill(0) : 0])) : null
    },
    asks: ([what]) => { this.#asks(what as ScriptAsks) },
    vehicles: () => this.#ctx.links().flatMap((l) => l.visibleVehicles.map((v) => v.key)),
  }
}
