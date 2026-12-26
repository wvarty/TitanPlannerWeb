/** What code for Node finds without importing it. Imported before anything else in a worker. */
import '../missing.ts'
import { Buffer } from 'buffer'
import { system } from '../system.ts'

const process = { platform: system(), arch: 'x64', env: {} as Record<string, string>, argv: [] as string[], versions: {}, cwd: () => '/', on() {}, off() {}, nextTick: (f: () => void) => queueMicrotask(f) }
// a message goes ahead of no timer, and unlike one is not held back to 4 ms
const { port1, port2 } = new MessageChannel()
const waiting: (() => void)[] = []
port1.onmessage = () => waiting.shift()?.()
const setImmediate = (f: (...args: unknown[]) => void, ...args: unknown[]): void => {
  waiting.push(() => f(...args))
  port2.postMessage(0)
}
Object.assign(globalThis, { Buffer, process, setImmediate, global: globalThis })
// Node's timers are objects; a browser has no process that one could keep from ending
Object.defineProperty(Number.prototype, 'unref', { value(this: number) { return Number(this) }, configurable: true })
