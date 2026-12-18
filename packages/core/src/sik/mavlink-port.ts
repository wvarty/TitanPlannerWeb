/** A serial port of the vehicle, or its shell, over the link: SERIAL_CONTROL. TP ExtLibs/ArduPilot/Mavlink/MAVLinkSerialPort.cs, MAVLinkInterface.SendSerialControl. */
import type { Link, Vehicle } from '../link/index.ts'
import { SERIAL_CONTROL_DEV, SERIAL_CONTROL_FLAG } from '../mavlink/generated/enums.ts'
import type { RawPort } from './port.ts'

const SIZE = 70
const { EXCLUSIVE, RESPOND, MULTI } = SERIAL_CONTROL_FLAG
export class MavlinkPort implements RawPort {
  readonly label: string
  baud: number
  readonly #link: Link
  readonly #vehicle: Vehicle
  readonly #device: number
  /** how long the vehicle waits for more before it answers, ms */
  readonly #wait: number
  #offs: (() => void)[] = []
  #asked = 0

  constructor(link: Link, vehicle: Vehicle, device: number, o: { baud?: number; wait?: number } = {}) {
    this.#link = link
    this.#vehicle = vehicle
    this.#device = device
    this.baud = o.baud ?? 0
    this.#wait = o.wait ?? 10
    this.label = Object.entries(SERIAL_CONTROL_DEV).find(([, d]) => d === device)?.[0] ?? `port ${device}`
  }
  open(got: (data: Uint8Array) => void, failed: (e: Error) => void): void {
    if (!this.#link.isOpen || this.#link.playback || this.#link.readOnly) throw new Error('Not connected')
    this.#send([], EXCLUSIVE | RESPOND | MULTI, this.baud)
    const ask = () => {
      this.#asked = Date.now()
      this.#send([], EXCLUSIVE | RESPOND | MULTI)
    }
    const timer = setInterval(() => { if (Date.now() - this.#asked >= this.#wait) ask() }, Math.max(20, this.#wait))
    this.#offs = [
      () => clearInterval(timer),
      this.#link.subscribe('SERIAL_CONTROL', this.#vehicle, (d) => {
        if (d.device !== this.#device || d.count === 0) return
        got(Uint8Array.from(d.data.slice(0, d.count)))
        ask()
      }),
      this.#link.onClosed(() => failed(new Error('The connection to the vehicle was lost.'))),
    ]
  }
  #send(data: number[], flags: number, baudrate = 0): void {
    this.#link.send('SERIAL_CONTROL', { device: this.#device, flags, timeout: data.length ? 0 : this.#wait, baudrate, count: data.length, data: [...data, ...new Array<number>(SIZE - data.length).fill(0)] }, this.#vehicle)
  }
  async write(data: Uint8Array): Promise<void> {
    for (let i = 0; i < data.length; i += SIZE) {
      // not to flood the port
      await new Promise<void>((r) => setTimeout(r, 10))
      this.#send([...data.subarray(i, i + SIZE)], i + SIZE >= data.length ? EXCLUSIVE | RESPOND : EXCLUSIVE)
    }
  }
  async setBaud(baud: number): Promise<void> {
    this.baud = baud
    this.#send([], EXCLUSIVE | RESPOND | MULTI, baud)
  }
  async close(): Promise<void> {
    if (this.#offs.length === 0) return
    this.#offs.forEach((f) => f())
    this.#offs = []
    // without EXCLUSIVE the vehicle takes the port back
    if (this.#link.isOpen) this.#send([], 0)
  }
}
