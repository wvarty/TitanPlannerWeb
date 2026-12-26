/**
 * The serialport package over Web Serial: packages/transports and packages/outputs open ports as they do in the desktop app. The
 * browser has only the ports the person allowed this site to use, and gives them no names.
 */
import { Buffer } from 'buffer'
import { EventEmitter } from './events.ts'

type Done = (e: Error | null) => void
/** Web Serial takes what it can hold before it loses bytes; its own 255 is 2 ms of a fast board */
const BUFFER = 64 * 1024
const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0')

/** What the common USB ids are, as a port has no other name here. */
const boards: Record<string, string> = {
  '1209:5740': 'ArduPilot (ChibiOS)', '1209:5741': 'ArduPilot (ChibiOS)', '0483:5740': 'STM32 Virtual COM Port', '10C4:EA60': 'CP210x USB to UART',
  '1A86:7523': 'CH340 USB to UART', '1A86:55D4': 'CH9102 USB to UART',
}
const makers: Record<string, string> = {
  1209: 'ArduPilot', '2DAE': 'CubePilot', 3162: 'Holybro', '26AC': '3D Robotics', '27AC': 'CubePilot', '1FC9': 'NXP', 2341: 'Arduino', '0403': 'FTDI USB to UART',
  '067B': 'Prolific USB to UART', '303A': 'Espressif', '0483': 'STMicroelectronics', '1546': 'u-blox GNSS receiver', '2E8A': 'Raspberry Pi',
}
interface Known { path: string; port: SerialPort_ }
type SerialPort_ = globalThis.SerialPort
/** A port keeps its name while the page is open; one of two alike that comes back takes the first that is free. */
const names = new WeakMap<SerialPort_, string>()
function nameOf(port: SerialPort_): string {
  const { usbVendorId: v, usbProductId: p, bluetoothServiceClassId: b } = port.getInfo()
  return v !== undefined ? `USB ${hex(v)}:${hex(p ?? 0)}` : b !== undefined ? 'Bluetooth' : 'Serial'
}
async function ports(): Promise<Known[]> {
  // one that is unplugged stays on the browser's list while the site may use it
  const here = ((await navigator.serial?.getPorts()) ?? []).filter((p) => (p as { connected?: boolean }).connected !== false)
  const used = new Set(here.map((p) => names.get(p)))
  return here.map((port) => {
    let path = names.get(port)
    if (path === undefined) {
      const base = nameOf(port)
      path = base
      for (let n = 2; used.has(path); n++) path = `${base} #${n}`
      names.set(port, path)
      used.add(path)
    }
    return { path, port }
  })
}

export class SerialPort extends EventEmitter {
  static async list() {
    return (await ports()).map(({ path, port }) => {
      const { usbVendorId: v, usbProductId: p } = port.getInfo()
      const ids = v === undefined ? undefined : { vendorId: hex(v), productId: hex(p ?? 0) }
      return { path, friendlyName: (ids && (boards[`${ids.vendorId}:${ids.productId}`] ?? makers[ids.vendorId])) ?? path, ...ids }
    })
  }

  readonly path: string
  baudRate: number
  isOpen = false
  #port: SerialPort_ | undefined
  #reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  #reading: Promise<void> | undefined
  #writer: WritableStreamDefaultWriter<Uint8Array> | undefined
  #signals: SerialOutputSignals = {}
  /** open and close, one after the other */
  #last: Promise<unknown> = Promise.resolve()

  constructor(o: { path: string; baudRate: number; autoOpen?: boolean }) {
    super()
    this.path = o.path
    this.baudRate = o.baudRate
    if (o.autoOpen !== false) this.open((e) => e && this.emit('error', e))
  }
  #then(work: () => Promise<void>, done?: Done): void {
    const p = this.#last.then(work)
    this.#last = p.catch(() => undefined)
    void p.then(() => done?.(null), (e: unknown) => done?.(e instanceof Error ? e : new Error(String(e))))
  }

  open(done?: Done): void {
    this.#then(async () => {
      const port = (await ports()).find((p) => p.path === this.path)?.port
      if (!port) throw new Error('No such port')
      await this.#start(port)
      port.addEventListener('disconnect', this.#gone)
    }, done)
  }
  async #start(port: SerialPort_): Promise<void> {
    try {
      await port.open({ baudRate: this.baudRate, bufferSize: BUFFER })
    } catch (e) {
      // the browser doesn't say whether it is another program, or another page
      if (e instanceof DOMException && (e.name === 'NetworkError' || e.name === 'InvalidStateError')) throw new Error('Port is busy', { cause: e })
      throw e
    }
    this.#port = port
    this.#writer = port.writable?.getWriter()
    this.isOpen = true
    this.#reading = this.#read(port)
  }
  async #read(port: SerialPort_): Promise<void> {
    // a framing error or an overrun ends one stream, and there is another to go on with; a port that has gone has none
    while (this.#port === port && port.readable) {
      const reader = (this.#reader = port.readable.getReader())
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          this.emit('data', Buffer.from(value.buffer, value.byteOffset, value.length))
        }
      } catch (e) {
        console.warn(`${this.path}: ${e instanceof Error ? e.message : String(e)}`)
      } finally {
        reader.releaseLock()
      }
    }
    if (this.#port === port) this.#gone()
  }
  #gone = (): void => {
    const port = this.#port
    if (!port) return
    this.#port = undefined
    this.isOpen = false
    port.removeEventListener('disconnect', this.#gone)
    this.#writer?.releaseLock()
    const reading = this.#reading
    void (async () => {
      await this.#reader?.cancel().catch(() => undefined)
      await reading
      await port.close().catch(() => undefined)
    })()
    this.emit('close')
  }
  async #stop(): Promise<SerialPort_ | undefined> {
    const port = this.#port
    this.#port = undefined
    this.isOpen = false
    if (!port) return undefined
    await this.#reader?.cancel().catch(() => undefined)
    await this.#reading
    const writer = this.#writer
    // closing waits until all of it is sent; a device that takes nothing must not hold it up
    const sent = writer?.close().then(() => true, () => true) ?? true
    if (!(await Promise.race([sent, new Promise<false>((r) => setTimeout(() => r(false), 500))]))) await writer?.abort().catch(() => undefined)
    writer?.releaseLock()
    await port.close().catch(() => undefined)
    return port
  }
  close(done?: Done): void {
    this.#then(async () => {
      const port = await this.#stop()
      port?.removeEventListener('disconnect', this.#gone)
      this.emit('close')
    }, done)
  }
  /** Web Serial sets the speed as it opens a port: it is closed for a moment. */
  update({ baudRate }: { baudRate: number }, done?: Done): void {
    this.#then(async () => {
      const port = await this.#stop()
      if (!port) throw new Error('Port is not open')
      this.baudRate = baudRate
      await this.#start(port)
      await port.setSignals(this.#signals)
    }, done)
  }
  set({ dtr, rts }: { dtr?: boolean; rts?: boolean }, done?: Done): void {
    this.#signals = { ...(dtr !== undefined && { dataTerminalReady: dtr }), ...(rts !== undefined && { requestToSend: rts }) }
    const set = this.#port?.setSignals(this.#signals) ?? Promise.reject(new Error('Port is not open'))
    void set.then(() => done?.(null), (e: Error) => done?.(e))
  }
  write(data: Uint8Array | string, done?: Done): boolean {
    const bytes = typeof data === 'string' ? Buffer.from(data) : Uint8Array.from(data)
    const sent = this.#writer && this.#port ? this.#writer.write(bytes) : Promise.reject(new Error('Port is not open'))
    void sent.then(() => done?.(null), (e: Error) => done?.(e))
    return true
  }
  drain(done?: Done): void {
    void (this.#writer?.ready ?? Promise.resolve()).then(() => done?.(null), (e: Error) => done?.(e))
  }
}
