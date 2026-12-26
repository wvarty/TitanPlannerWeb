/** What both workers do: the page's messages, the console that also goes to the page, and `fetch` with the relay. */
import { mount } from '../files.ts'
import { webFetch } from '../fetch.ts'
import type { FromWorker, ToWorker } from '../messages.ts'
import type { Port } from '@tgcs/core/rpc/index.ts'

/** TypeScript's DOM library takes this for a window. */
interface Scope {
  postMessage(m: FromWorker): void
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null
}
const scope = globalThis as unknown as Scope
export const tell = (m: FromWorker): void => scope.postMessage(m)

const said = (v: unknown): string => (typeof v === 'string' ? v : v instanceof Error ? (v.stack ?? v.message) : JSON.stringify(v) ?? String(v))
for (const [name, level] of [['log', 'info'], ['info', 'info'], ['warn', 'warning'], ['error', 'error']] as const) {
  const own = console[name].bind(console)
  console[name] = (...all: unknown[]) => {
    own(...all)
    tell({ log: { level, text: all.map(said).join(' ') } })
  }
}
addEventListener('unhandledrejection', (e) => console.error(e.reason))
globalThis.fetch = webFetch(globalThis.fetch.bind(globalThis), location)

const portOf = (port: MessagePort): Port => ({
  postMessage: (m, transfer) => port.postMessage(m, (transfer ?? []) as Transferable[]),
  onMessage(cb) {
    const listener = (e: MessageEvent) => cb(e.data)
    port.addEventListener('message', listener)
    port.start()
    return () => port.removeEventListener('message', listener)
  },
})
/** `attach` serves a window; `other` gets what is this worker's alone. */
export function listen(attach: (port: Port) => void, other: (m: ToWorker, port: MessagePort | undefined) => void): void {
  scope.onmessage = ({ data: m, ports }) => {
    if ('port' in m) attach(portOf(ports[0]!))
    else if ('mount' in m) {
      mount(m.mount, m.entries)
      tell({ mounted: m.mount })
    } else other(m, ports[0])
  }
  tell({ ready: true })
}
