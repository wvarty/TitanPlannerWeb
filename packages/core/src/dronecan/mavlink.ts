/** A vehicle's CAN bus over its MAVLink connection. TP GCSViews/ConfigurationView/ConfigDroneCAN.cs StartMavlinkCAN, SendFilter. */
import { doCommand, type Link, type Vehicle } from '../link/index.ts'
import { CAN_FILTER_OP, MAV_CMD } from '../mavlink/generated/enums.ts'
import { Emitter } from '../util/event.ts'
import { dlcToLength, lengthToDlc, type CanBus, type CanFrame } from './frame.ts'

const EXTENDED = 0x80000000

export class MavlinkBus implements CanBus {
  #link: Link
  #vehicle: Vehicle
  /** 1 or 2, as CAN 1 and CAN 2 */
  #bus: number
  #filter: readonly number[] = []
  #frame = new Emitter<CanFrame>()
  #offs: (() => void)[]
  #timer: TimerHandle | undefined
  readonly onFrame = this.#frame.event

  constructor(link: Link, vehicle: Vehicle, bus: number, filter: readonly number[]) {
    this.#link = link
    this.#vehicle = vehicle
    this.#bus = bus
    this.#filter = filter
    // TP takes the other bus's frames too, and those with 11 bit ids
    const take = (f: { bus: number; id: number; len: number; data: number[] }, fd: boolean) => {
      if (f.bus !== bus - 1 || !(f.id & EXTENDED)) return
      this.#frame.emit({ id: (f.id & 0x1fffffff) >>> 0, fd, data: Uint8Array.from(f.data.slice(0, Math.min(f.len, f.data.length))) })
    }
    this.#offs = [
      link.subscribe('CAN_FRAME', vehicle, (f) => take(f, false)),
      link.subscribe('CANFD_FRAME', vehicle, (f) => take(f, true)),
    ]
  }
  /** Asks for the bus. The autopilot goes on sending it for 5 s, so it is asked again every second. */
  async open(signal?: AbortSignal): Promise<void> {
    this.#sendFilter()
    const r = await doCommand(this.#link, this.#vehicle, MAV_CMD.CAN_FORWARD, [this.#bus], { signal })
    if (r.outcome === 'rejected')
      throw new Error(`The autopilot doesn't pass on CAN ${this.#bus}: ${r.text}. Its CAN_P${this.#bus}_DRIVER parameter has to be set, and it has to have been rebooted since.`)
    this.#timer = setInterval(() => {
      if (!this.#link.isOpen) return
      this.#sendFilter()
      this.#link.command(this.#vehicle, MAV_CMD.CAN_FORWARD, [this.#bus])
    }, 1000)
  }
  send({ id, data, fd }: CanFrame): void {
    if (!this.#link.isOpen) return
    const size = fd ? 64 : 8
    const padded = new Array<number>(size).fill(0)
    data.forEach((b, i) => (padded[i] = b))
    this.#link.send(fd ? 'CANFD_FRAME' : 'CAN_FRAME', {
      target_system: this.#vehicle.sysid, target_component: this.#vehicle.compid, bus: this.#bus - 1,
      id: (id | EXTENDED) >>> 0, len: dlcToLength(lengthToDlc(data.length)), data: padded,
    }, this.#vehicle)
  }
  /** The data type ids to have sent; none for all. */
  setFilter(ids: readonly number[]): void {
    this.#filter = ids
    if (this.#timer !== undefined) this.#sendFilter()
  }
  #sendFilter(): void {
    const to = { target_system: this.#vehicle.sysid, target_component: this.#vehicle.compid, bus: this.#bus }
    // sixteen at a time: the first replace what it had, the others are added
    for (let i = 0; i === 0 || i < this.#filter.length; i += 16) {
      const some = this.#filter.slice(i, i + 16)
      this.#link.send('CAN_FILTER_MODIFY', {
        ...to, operation: i === 0 ? CAN_FILTER_OP.CAN_FILTER_REPLACE : CAN_FILTER_OP.CAN_FILTER_ADD,
        num_ids: some.length, ids: [...some, ...new Array<number>(16 - some.length).fill(0)],
      }, this.#vehicle)
    }
  }
  close(): void {
    for (const off of this.#offs) off()
    if (this.#timer === undefined) return
    clearInterval(this.#timer)
    // bus 0 stops it, https://mavlink.io/en/messages/common.html#MAV_CMD_CAN_FORWARD; TP lets it run out
    if (this.#link.isOpen) this.#link.command(this.#vehicle, MAV_CMD.CAN_FORWARD, [0])
  }
}
