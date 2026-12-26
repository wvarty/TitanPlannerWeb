import { Emitter } from '@tgcs/core/util/event.ts'
import { BaseTransport } from './base.ts'

/**
 * Radios that only a window can reach (Web Bluetooth, WebUSB). The window opens the radio and says so; a link made on it has
 * its bytes passed back and forth under the radio's id.
 */
export class Radios {
  readonly #open = new Map<string, RadioTransport | undefined>()
  readonly #write = new Emitter<{ id: string; data: Uint8Array }>()
  readonly #close = new Emitter<{ id: string }>()
  /** to send by the radio */
  readonly onWrite = this.#write.event
  /** the link on the radio is done with it */
  readonly onClose = this.#close.event

  open(id: string): void {
    this.#open.set(id, undefined)
  }
  data(id: string, data: Uint8Array): void {
    this.#open.get(id)?.take(data)
  }
  closed(id: string, error: string | undefined): void {
    const t = this.#open.get(id)
    this.#open.delete(id)
    t?.gone(error)
  }
  /** for a link's transport: false when no window has that radio */
  use(id: string, t: RadioTransport): boolean {
    if (!this.#open.has(id)) return false
    this.#open.set(id, t)
    return true
  }
  write(id: string, data: Uint8Array): void {
    this.#write.emit({ id, data })
  }
  release(id: string): void {
    if (this.#open.delete(id)) this.#close.emit({ id })
  }
}
export const radios = new Radios()

export class RadioTransport extends BaseTransport {
  readonly kind: 'ble' | 'winusb' | 'native'
  readonly id: string
  readonly label: string
  readonly #radio: string
  readonly #radios: Radios

  constructor(kind: 'ble' | 'winusb' | 'native', id: string, label: string, all: Radios = radios) {
    super()
    this.kind = kind
    this.#radio = id
    this.id = `${kind}:${id}`
    this.label = label
    this.#radios = all
  }
  protected async start(): Promise<void> {
    if (!this.#radios.use(this.#radio, this)) throw new Error(`${this.label} is not connected.`)
  }
  protected async stop(): Promise<void> {
    this.#radios.release(this.#radio)
  }
  protected send(data: Uint8Array): void {
    this.#radios.write(this.#radio, data)
    this.sent(data.length)
  }
  take(data: Uint8Array): void {
    this.received(data)
  }
  gone(error: string | undefined): void {
    this.lost(error ?? `${this.label} disconnected.`)
  }
}
