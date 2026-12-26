import type { Transport, TransportState } from '@tgcs/core/link/transport.ts'
import { createServer } from 'node:net'
import { createSocket } from 'node:dgram'

export const text = (d: Uint8Array): string => Buffer.from(d).toString('latin1')
export const bytes = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'latin1'))

/** What a transport has said and received so far. */
export function watch(t: Transport): { states: TransportState[]; data: () => string } {
  const states: TransportState[] = []
  let data = ''
  t.onState((s) => states.push(s))
  t.onData((d) => (data += text(d)))
  return { states, data: () => data }
}

export async function until(what: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error(`Waited ${ms} ms for ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

export function freeTcpPort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })
}
export function freeUdpPort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createSocket('udp4').bind(0, () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}
