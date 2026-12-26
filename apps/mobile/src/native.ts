/** The page's half of NativeLinksPlugin.java. */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { NativeHost, NativePort } from '@tgcs/ui/connection/native-radio.ts'

interface NativeLinks {
  list(): Promise<{ ports: NativePort[]; addresses: string[] }>
  openUsb(o: { device: string; port: number; baud: number }): Promise<{ id: string }>
  openNet(o: { kind: string; host: string; port: number; localPort?: number }): Promise<{ id: string }>
  write(o: { id: string; data: string }): Promise<void>
  close(o: { id: string }): Promise<void>
  keepRunning(o: { on: boolean; text: string }): Promise<void>
  keepScreenOn(o: { on: boolean }): Promise<void>
  addListener(event: 'data', f: (e: { id: string; data: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'gone', f: (e: { id: string; why: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'usb', f: () => void): Promise<PluginListenerHandle>
}

export const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export const toBase64 = (data: Uint8Array): string => btoa(String.fromCharCode(...data))

export async function startNative(plugin: NativeLinks = registerPlugin<NativeLinks>('NativeLinks')): Promise<NativeHost> {
  const lines = new Map<string, { onData(d: Uint8Array): void; onGone(why: string): void }>()
  // what came before the page knew the line's id
  const early = new Map<string, Uint8Array[]>()
  await plugin.addListener('data', ({ id, data }) => {
    const bytes = fromBase64(data), line = lines.get(id)
    if (line) line.onData(bytes)
    else early.set(id, [...(early.get(id) ?? []), bytes].slice(-50))
  })
  await plugin.addListener('gone', ({ id, why }) => {
    const line = lines.get(id)
    lines.delete(id)
    early.delete(id)
    line?.onGone(why)
  })
  return {
    list: () => plugin.list(),
    async open(what, onData, onGone) {
      const { id } = what.kind === 'usb' ? await plugin.openUsb(what) : await plugin.openNet(what)
      lines.set(id, { onData, onGone })
      const before = early.get(id) ?? []
      early.delete(id)
      before.forEach(onData)
      return {
        write: (d) => plugin.write({ id, data: toBase64(d) }),
        async close() {
          lines.delete(id)
          await plugin.close({ id })
          early.delete(id)
        },
      }
    },
    onUsb: (changed) => void plugin.addListener('usb', changed),
    keepRunning: (on, text) => plugin.keepRunning({ on, text }),
    keepScreenOn: (on) => plugin.keepScreenOn({ on }),
  }
}
