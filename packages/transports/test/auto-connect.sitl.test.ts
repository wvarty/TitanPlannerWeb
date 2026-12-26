/** P-CONN-12 against ArduPilot: the look that finds it must leave its port ready for the link that follows. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { connectFeature, createTransport } from '../src/index.ts'
import { sitlMissing, startSitl, type Sitl } from './sitl.ts'
import { until } from './util.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => p.postMessage(m),
  onMessage(cb) {
    const on = (e: MessageEvent) => cb(e.data)
    p.addEventListener('message', on)
    p.start()
    return () => p.removeEventListener('message', on)
  },
})
const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `SKIPPED, ${missing}` : 'the AutoConnect list', () => {
  let sitl: Sitl
  beforeAll(async () => { sitl = await startSitl({ vehicle: 'copter', speedup: 5 }) }, 120_000)
  afterAll(() => sitl?.stop())
  it('finds a vehicle by TCP, and the link it leads to gets its parameters', async () => {
    const host = new LinkHost({ createTransport, listSerialPorts: async () => [], createLog: () => undefined, readFile: async () => new Uint8Array() }, { connect: connectFeature() })
    const { port1, port2 } = new MessageChannel()
    host.attach(portOf(port1))
    const client = createClient<typeof linkMethods, LinkEvents>(portOf(port2))
    try {
      const found: LinkEvents['connectFound'][] = []
      client.on('connectFound', (f) => found.push(f))
      await client.call('connect.configure', { list: [{ Label: 'Mavlink sitl port', Enabled: true, Port: sitl.port, Protocol: 'Tcp', Format: 'MAVLink', Direction: 'Outbound', ConfigString: sitl.host }] })
      await until(() => found.length > 0, 30_000)
      expect(found).toEqual([{ transport: { kind: 'tcp', host: sitl.host, port: sitl.port }, label: `TCP ${sitl.host}:${sitl.port}`, description: 'Mavlink sitl port', by: 'list' }])
      const vehicle = await client.call('link.connect', { transport: found[0]!.transport, getParams: true, readOnly: false })
      expect(vehicle).toMatchObject({ sysid: 1, compid: 1 })
      expect(found).toHaveLength(1)
    } finally {
      client.close()
      await host.stop()
      port1.close()
    }
  }, 120_000)
})
