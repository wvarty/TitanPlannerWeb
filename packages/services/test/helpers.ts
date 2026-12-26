import type { servicesMethods, ServicesEvents } from '@tgcs/core/api/services.ts'
import { createClient, type Client, type Port } from '@tgcs/core/rpc/index.ts'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { onTestFinished } from 'vitest'
import { ServicesHost } from '../src/index.ts'

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tgcs-services-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return dir
}
export function put(path: string, data: string | Uint8Array): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
  return path
}

export const png = (tag = 0): Uint8Array<ArrayBuffer> => Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, tag)
export const jpeg = (tag = 0): Uint8Array<ArrayBuffer> => Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, tag)

/** A fetch that never leaves the test, and the addresses it was asked for. */
export function fakeFetch(answer: (url: string, init?: RequestInit) => Response | Promise<Response>): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = []
  return {
    urls,
    fetch: async (input, init) => {
      const url = String(input)
      urls.push(url)
      return answer(url, init)
    },
  }
}
export const noFetch: typeof fetch = () => Promise.reject(new Error('no network in this test'))

export async function localServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const server = createServer(handler)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  onTestFinished(() => {
    server.closeAllConnections()
    server.close()
  })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** Two ends that copy what they pass, as a MessagePort does. */
export function portPair(): [Port, Port] {
  const listeners: [Set<(m: unknown) => void>, Set<(m: unknown) => void>] = [new Set(), new Set()]
  const end = (me: 0 | 1): Port => ({
    postMessage: (m) => {
      const copy: unknown = structuredClone(m)
      queueMicrotask(() => listeners[me === 0 ? 1 : 0].forEach((l) => l(copy)))
    },
    onMessage: (cb) => {
      listeners[me].add(cb)
      return () => listeners[me].delete(cb)
    },
  })
  return [end(0), end(1)]
}
export type ServicesClient = Client<typeof servicesMethods, ServicesEvents>
export function hostWith(fetch: typeof globalThis.fetch, dataDir = tempDir(), logDir = join(dataDir, 'logs')): {
  host: ServicesHost; client: ServicesClient; dataDir: string; logDir: string
} {
  const host = new ServicesHost({ dataDir, logDir, fetch })
  onTestFinished(() => host.stop())
  const [a, b] = portPair()
  host.attach(a)
  return { host, client: createClient<typeof servicesMethods, ServicesEvents>(b), dataDir, logDir }
}
