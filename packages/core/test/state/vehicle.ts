import { encodeV1, encodeV2, FrameParser, type MavFrame, type MavMessageName, type MavMessages } from '../../src/mavlink/index.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { ParamList } from '../../src/params/param.ts'
import type { Firmware, VehicleContext } from '../../src/state/context.ts'
import { CurrentState } from '../../src/state/current-state.ts'
import { SharedState } from '../../src/state/shared.ts'

export const T0 = Date.UTC(2026, 11, 14, 12)

/** A copter on a live link, with a clock the test moves. */
export class FakeVehicle implements VehicleContext {
  sysid = 1
  compid = 1
  aptype = 2
  apname = 3
  firmware: Firmware = 'ArduCopter2'
  params = new ParamList()
  fence = new Map<number, MissionItem>()
  lastValidPacket = T0
  packetsLost = 0
  packetsNotLost = 0
  playback = false
  connected = true
  time = T0
  now(): number {
    return this.time
  }
  param(name: string, value: number): void {
    this.params.set({ name, value, type: 9 })
  }
}

export function frames<N extends MavMessageName>(
  name: N, values: Partial<MavMessages[N]>, opt: { sysid?: number; compid?: number; time?: number; v1?: boolean } = {},
): MavFrame[] {
  const from = { sysid: opt.sysid ?? 1, compid: opt.compid ?? 1 }
  return new FrameParser().push(opt.v1 ? encodeV1(name, values, from) : encodeV2(name, values, from), opt.time ?? T0)
}

export class Rig {
  readonly vehicle = new FakeVehicle()
  readonly shared = new SharedState()
  readonly cs: CurrentState
  constructor(change?: (v: FakeVehicle) => void) {
    change?.(this.vehicle)
    this.cs = new CurrentState(this.vehicle, this.shared)
  }
  /** Reads one packet `ms` after the last. */
  read<N extends MavMessageName>(name: N, values: Partial<MavMessages[N]>, ms = 0, from: { sysid?: number; compid?: number; v1?: boolean } = {}): void {
    this.vehicle.time += ms
    this.vehicle.lastValidPacket = this.vehicle.time
    const list = frames(name, values, { ...from, time: this.vehicle.time })
    if (list.length !== 1) throw new Error(`${name} did not parse`)
    this.cs.handle(list[0]!)
  }
  heartbeat(armed: boolean, custom_mode = 5, ms = 0): void {
    this.read('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 1 | (armed ? 128 : 0), custom_mode, system_status: armed ? 4 : 3, mavlink_version: 3 }, ms)
  }
}
