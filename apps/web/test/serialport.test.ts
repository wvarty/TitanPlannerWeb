/** Web Serial under packages/transports' own serial link, as the link worker has it. */
import { SerialTransport } from '@tgcs/transports/serial.ts'
import { afterEach, expect, test, vi } from 'vitest'
import { SerialPort } from '../src/shims/serialport.ts'

class FakePort extends EventTarget {
  readonly opened: number[] = []
  readonly signals: SerialOutputSignals[] = []
  readonly sent: number[] = []
  connected = true
  busy = false
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  device: ReadableStreamDefaultController<Uint8Array> | undefined
  readonly #ids: SerialPortInfo
  constructor(ids: SerialPortInfo) {
    super()
    this.#ids = ids
  }
  getInfo = () => this.#ids
  #stream(): void { this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.device = c) }) }
  async open({ baudRate }: SerialOptions): Promise<void> {
    if (this.busy) throw new DOMException('Failed to open serial port.', 'NetworkError')
    if (this.readable) throw new DOMException('The port is already open.', 'InvalidStateError')
    this.opened.push(baudRate)
    this.#stream()
    this.writable = new WritableStream({ write: (b) => void this.sent.push(...b) })
  }
  async close(): Promise<void> {
    if (this.readable?.locked || this.writable?.locked) throw new TypeError('Cannot cancel a locked stream')
    this.readable = this.writable = null
  }
  setSignals = async (s: SerialOutputSignals) => void this.signals.push(s)
  /** a break or an overrun: the stream ends, and the port has another */
  stumble(): void {
    const old = this.device!
    this.#stream()
    old.error(new DOMException('Framing error', 'FramingError'))
  }
  unplug(): void {
    this.connected = false
    this.readable = null
    this.device!.error(new DOMException('The device has been lost.', 'NetworkError'))
    this.dispatchEvent(new Event('disconnect'))
  }
}
const plug = (...ports: FakePort[]) => vi.stubGlobal('navigator', { serial: { getPorts: async () => ports } })
afterEach(() => vi.unstubAllGlobals())
const cube = () => new FakePort({ usbVendorId: 0x2dae, usbProductId: 0x1016 })
const link = (path: string) => new SerialTransport(path, 115200, { settle: 0, create: (o) => new SerialPort(o) as never })

test('ports are named by their USB ids, and two alike told apart', async () => {
  plug(cube(), new FakePort({ usbVendorId: 0x1209, usbProductId: 0x5741 }), cube(), new FakePort({}))
  expect((await SerialPort.list()).map((p) => [p.path, p.friendlyName])).toEqual([
    ['USB 2DAE:1016', 'CubePilot'], ['USB 1209:5741', 'ArduPilot (ChibiOS)'], ['USB 2DAE:1016 #2', 'CubePilot'], ['Serial', 'Serial'],
  ])
})
test('a link opens, hears, sends, changes its speed and closes', async () => {
  const p = cube()
  plug(p)
  const t = link('USB 2DAE:1016'), heard: number[] = []
  t.onData((d) => heard.push(...d))
  await t.open()
  expect(p.signals.at(-1)).toEqual({ dataTerminalReady: true, requestToSend: true })
  p.device!.enqueue(Uint8Array.of(1, 2))
  p.stumble()
  await vi.waitFor(() => expect(p.readable!.locked).toBe(true))
  p.device!.enqueue(Uint8Array.of(3))
  await vi.waitFor(() => expect(heard).toEqual([1, 2, 3]))
  t.write(Uint8Array.of(9, 8))
  await vi.waitFor(() => expect(p.sent).toEqual([9, 8]))
  await t.setBaud(57600)
  expect(p.opened).toEqual([115200, 57600])
  expect(p.signals.at(-1)).toEqual({ dataTerminalReady: true, requestToSend: true })
  t.write(Uint8Array.of(7))
  await vi.waitFor(() => expect(p.sent).toEqual([9, 8, 7]))
  await t.close()
  expect(p.readable).toBeNull()
  await t.open()
  await t.close()
})
test('why a port did not open, or was lost, is said as for any other', async () => {
  const p = cube()
  plug(p)
  await expect(link('USB 1:2').open()).rejects.toThrow('There is no port USB 1:2')
  p.busy = true
  await expect(link('USB 2DAE:1016').open()).rejects.toThrow('USB 2DAE:1016 is in use by another program.')
  p.busy = false
  const t = link('USB 2DAE:1016'), states: unknown[] = []
  t.onState((s) => states.push(s))
  await t.open()
  p.unplug()
  await vi.waitFor(() => expect(states.at(-1)).toEqual({ error: 'USB 2DAE:1016 was unplugged, or stopped working.' }))
  expect(await SerialPort.list()).toEqual([])
})
