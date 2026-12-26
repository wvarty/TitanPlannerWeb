/** The Android app's USB serial, UDP and TCP, as radios of the window: docs/adr/0005, 0016. */
import type { TransportSpec } from '@tgcs/core/api/link.ts'
import { knowRadio, queue, type Radio } from './radios.ts'

export interface NativePort { device: string; port: number; vendorId: number; productId: number; name: string; serial?: string; allowed: boolean }
export type NativeOpen = { kind: 'usb'; device: string; port: number; baud: number } | { kind: 'udp' | 'udpcl' | 'tcp'; host: string; port: number; localPort?: number }
/** What apps/mobile/src/native.ts puts at `globalThis.tgcsNative`. It carries bytes: every packet is made by the link host. */
export interface NativeHost {
  list(): Promise<{ ports: NativePort[]; addresses: string[] }>
  open(what: NativeOpen, onData: (d: Uint8Array) => void, onGone: (why: string) => void): Promise<{ write(d: Uint8Array): Promise<void>; close(): Promise<void> }>
  /** something was plugged in or out */
  onUsb(changed: () => void): void
  keepRunning(on: boolean, text: string): Promise<void>
  keepScreenOn(on: boolean): Promise<void>
}
export const native = (): NativeHost | undefined => (globalThis as { tgcsNative?: NativeHost }).tgcsNative

export function nativeRadio(id: string, label: string, what: () => NativeOpen | Promise<NativeOpen>): Radio {
  return {
    id, label,
    async open(onData, onLost) {
      const host = native()
      if (!host) throw new Error(`${label} needs the Android app.`)
      const up = await host.open(await what(), onData, (why) => onLost(`${label}: ${why}`))
      return { write: queue((d) => up.write(d)), close: () => up.close() }
    },
  }
}
/** A UDP or TCP link as a radio of the window; any other as it is. */
export function nativeSpec(t: TransportSpec, label: string): TransportSpec {
  if (t.kind !== 'udp' && t.kind !== 'udpcl' && t.kind !== 'tcp') return t
  const host = t.kind === 'udp' ? '' : t.host, id = `${t.kind}:${host}:${t.port}`
  knowRadio(nativeRadio(id, label, () => ({ kind: t.kind, host, port: t.port })))
  return { kind: 'native', id, label }
}
