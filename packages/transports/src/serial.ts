import { access } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { SerialPort, type SerialPortMock } from 'serialport'
import { BaseTransport } from './base.ts'
import { serialGate } from './serial-gate.ts'

type Port = SerialPort | SerialPortMock

export interface SerialOptions {
  /** TP waits a second after opening before it says anything: a board that is starting may take it for its bootloader's. */
  settle?: number
  /** pulse DTR once it is open: TP's `CHK_resetapmonconnect`, MainV2.doConnect */
  reset?: boolean
  /** replaceable in tests */
  create?: (o: { path: string; baudRate: number; autoOpen: false }) => Port
}

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

/** TP WinSerialPort: a write that takes longer is given up */
const WRITE_TIMEOUT = 500

/**
 * TP CommsSerialPort.cs, opened as MainV2.cs AssertSerialLines has it: DTR and RTS both on, so that a radio with flow
 * control sees CTS and transmits.
 *
 * An ESP32 (an ELRS transmitter, for one) is held in reset while RTS is on and DTR isn't. So DTR goes on before RTS,
 * and RTS off before DTR.
 */
export class SerialTransport extends BaseTransport {
  readonly kind = 'serial'
  readonly id: string
  readonly label: string
  baud: number
  readonly #path: string
  readonly #settle: number
  readonly #reset: boolean
  readonly #create: NonNullable<SerialOptions['create']>
  #port: Port | undefined
  #watch: NodeJS.Timeout | undefined
  /** writes the port hasn't finished, and since when it has not finished any */
  #pending = 0
  #waitingSince = 0

  constructor(path: string, baud = 115200, o: SerialOptions = {}) {
    super()
    this.#path = path
    this.baud = baud
    this.id = `serial:${path}`
    this.label = path
    this.#settle = o.settle ?? 1000
    this.#reset = o.reset ?? false
    this.#create = o.create ?? ((options) => new SerialPort(options))
  }

  protected async start(signal: AbortSignal): Promise<void> {
    serialGate.check()
    const port = this.#create({ path: this.#path, baudRate: this.baud, autoOpen: false })
    this.#port = port
    this.#pending = 0
    const gone = () => {
      if (this.#port === port) this.lost(`${this.#path} was unplugged, or stopped working.`)
    }
    port.on('data', (d: Buffer) => this.received(d))
    port.on('end', gone)
    port.on('error', gone)
    await new Promise<void>((resolve, reject) => {
      port.open((e) => (e ? reject(this.#openError(e)) : resolve()))
    })
    port.on('close', gone)
    if (this.#port !== port) return this.#shut(port)
    // some drivers let a port that has gone read as one that is merely quiet; its device file does go. A COM port has none.
    if (await exists(this.#path)) this.#watch = setInterval(() => void exists(this.#path).then((there) => there || gone()), 1000)
    await this.#lines(port, true, false)
    await this.#lines(port, true, true)
    await delay(this.#settle, undefined, { signal })
    if (this.#reset) await this.toggleDTR()
  }

  protected async stop(): Promise<void> {
    clearInterval(this.#watch)
    const port = this.#port
    this.#port = undefined
    if (port?.isOpen) await this.#shut(port)
  }
  async #shut(port: Port): Promise<void> {
    const until = performance.now() + WRITE_TIMEOUT
    while (this.#pending > 0 && port.isOpen && performance.now() < until) await delay(5)
    await this.#lines(port, true, false)
    await this.#lines(port, false, false)
    await new Promise<void>((done) => port.close(() => done()))
  }

  /** A port without these lines (a pty, some Bluetooth ones) works without them. */
  #lines(port: Port, dtr: boolean, rts: boolean): Promise<void> {
    return new Promise((done) => {
      if (port.isOpen) port.set({ dtr, rts }, () => done())
      else done()
    })
  }

  /** Resets a board wired to reset on DTR, an ESP32 too. TP toggleDTR, for its "reset on connect" setting. */
  async toggleDTR(): Promise<void> {
    const port = this.#port
    if (!port?.isOpen) throw new Error(`${this.label} is not open`)
    await this.#lines(port, false, true)
    await this.#lines(port, false, false)
    await delay(50)
    await this.#lines(port, true, false)
    await this.#lines(port, true, true)
    await delay(50)
  }

  async setBaud(baud: number): Promise<void> {
    const port = this.#port
    if (!port?.isOpen) throw new Error(`${this.label} is not open`)
    await new Promise<void>((resolve, reject) => port.update({ baudRate: baud }, (e) => (e ? reject(e) : resolve())))
    this.baud = baud
  }

  protected send(data: Uint8Array): void {
    const now = performance.now()
    if (this.#pending === 0) this.#waitingSince = now
    // the device isn't taking anything; TP loses the packet and keeps the link
    else if (now - this.#waitingSince > WRITE_TIMEOUT) return
    this.#pending++
    this.sent(data.length)
    this.#port!.write(Buffer.from(data.buffer, data.byteOffset, data.length), () => {
      this.#pending--
      this.#waitingSince = performance.now()
    })
  }

  /** The bindings give only the system's text. */
  #openError(e: Error): Error {
    const m = e.message
    const p = this.#path
    if (/no such|not found|does not exist|not configured/i.test(m)) return new Error(`There is no port ${p}. Check that the device is plugged in.`)
    if (/access denied|busy|\block/i.test(m)) return new Error(`${p} is in use by another program.`)
    if (/permission denied/i.test(m))
      return new Error(`You don't have permission to use ${p}. On Linux, add yourself to the dialout group and log in again.`)
    return new Error(`Couldn't open ${p}: ${m.replace(/^Error:? /, '')}`)
  }
}
