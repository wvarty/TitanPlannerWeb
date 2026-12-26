/** Radios, modules, CAN, signing and RTK have nothing to send on a read-only link, and say so. docs/parity/safety.md */
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { FeatureFactory, HostContext } from '@tgcs/core/host/feature.ts'
import { openLink } from '../../core/test/link/fake.ts'
import { rtcm1005 } from '../../core/test/rtcm/frames.ts'
import { dronecan } from '../src/dronecan.ts'
import { makeRtk } from '../src/rtk.ts'
import { signing } from '../src/signing.ts'
import { modules, sik, terminal } from '../src/sik.ts'

const stops: (() => unknown)[] = []
afterEach(async () => { for (const s of stops.splice(0).reverse()) await s() })

async function vehicle() {
  const o = await openLink({ readOnly: true })
  o.heartbeat(2)
  const v = o.vehicle()
  v.params.set({ name: 'CAN_SLCAN_CPORT', value: 1, type: 2 })
  Object.defineProperty(o.t, 'id', { value: 'serial:/dev/ttyACM0' })
  const ctx = { at: () => [o.link, v], links: () => [o.link], selected: () => [o.link, v], emit: () => undefined, onLink: () => undefined, config: { authKeys: [] } } as unknown as HostContext
  const ask = (f: FeatureFactory<never>, method: string, p: object) => Promise.resolve().then(() => (f(ctx) as { handlers: Record<string, (p: object, c: object) => unknown> }).handlers[method]!(p, { signal: new AbortController().signal, progress: () => undefined }))
  return { ...o, v, ask }
}
const way = { kind: 'vehicle', vehicle: 'x' }
const settings = { ssid: 'Titan', password: 'long enough', channel: 6, baud: 921600, join: false, ip: '192.168.1.200', gateway: '192.168.1.1', subnet: '255.255.255.0' }
it.each([
  ['sik.save', sik, { way, local: { changes: [{ id: 'S3', name: 'NETID', value: 77 }] } }], ['sik.reset', sik, { way }], ['sik.load', sik, { way }],
  ['terminal.open', terminal, { way: { kind: 'shell', vehicle: 'x' } }], ['esp8266.write', modules, { vehicle: 'x', settings }], ['esp8266.reset', modules, { vehicle: 'x' }],
  ['dronecan.connect', dronecan, { way: { ...way, kind: 'mavlink', bus: 1 } }], ['dronecan.prepareSlcan', dronecan, { vehicle: 'x', bus: 1 }], ['signing.use', signing, { vehicle: 'x', name: null }],
] as [string, FeatureFactory<never>, object][])('%s', async (method, feature, p) => {
  const o = await vehicle(), before = o.t.sent.length
  await expect(o.ask(feature, method, p)).rejects.toThrow(/^(Not connected|Connect to the vehicle first|This (connection|link) is read only)/)
  expect(o.t.sent.length).toBe(before)
})
it('corrections', async () => {
  const o = await vehicle(), before = o.t.sent.length, folder = await mkdtemp(join(tmpdir(), 'tgcs-ro-'))
  stops.push(() => rm(folder, { recursive: true, force: true }))
  const server = createServer((s) => {
    s.on('error', () => undefined)
    s.write(rtcm1005)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  stops.push(() => server.close())
  const ctx = { links: () => [o.link], selected: () => [o.link, o.v], emit: () => undefined } as unknown as HostContext
  const f = makeRtk()(ctx), call = { signal: new AbortController().signal, progress: () => undefined } as never
  stops.push(() => f.stop?.())
  await f.handlers['rtk.start']({ source: { kind: 'tcp', host: '127.0.0.1', port: (server.address() as { port: number }).port }, receiver: null, logDir: folder } as never, call)
  await vi.waitFor(() => expect((f.handlers['rtk.status']({}, call) as { messages: unknown[] }).messages).toHaveLength(1))
  expect(o.t.sent.length).toBe(before)
})
