import assert from 'node:assert/strict'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import type { AnyMethods } from '@tgcs/core/rpc/index.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import type { Write } from '@tgcs/core/setup/types.ts'
import { nodeFeatures } from '@tgcs/outputs/index.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { startSitl, type Sitl, type SitlOptions } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A vehicle of ArduPilot's simulator on a real link host, and what is told of it. */
export class Bench {
  readonly channel = new MessageChannel()
  readonly client = createClient<typeof linkMethods, LinkEvents>(portOf(this.channel.port2))
  readonly state: Record<string, unknown> = {}
  readonly params = new Map<string, Param>()
  host!: LinkHost
  /** features beside the app's own Node ones, such as the ground of terrainWith */
  extra: Record<string, FeatureFactory<AnyMethods>> = {}
  sitl: Sitl | undefined
  vehicle!: VehicleInfo
  get key() { return this.vehicle.key }
  async start(o: SitlOptions) {
    this.sitl = await startSitl(o)
    await this.connect(this.sitl.port, true)
  }
  /** SITL's second port, 2 above the first, is for a second ground station: it sees what the app has done. */
  async connect(port: number, getParams = false) {
    this.host = new LinkHost(nodePlatform(), { ...nodeFeatures, ...this.extra })
    this.host.attach(portOf(this.channel.port1))
    this.client.on('state', ({ changed }) => { Object.assign(this.state, changed) })
    this.client.on('params', ({ changed }) => { if (changed !== 'all') for (const p of changed) this.params.set(p.name, p) })
    for (let left = 20; ; left--) {
      try {
        this.vehicle = await this.client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port }, getParams, readOnly: false })
        break
      } catch (e) {
        // SITL opens its second port a moment after the first is taken
        if (left === 0 || !(e as Error).message.includes('refused')) throw e
        await sleep(500)
      }
    }
    await this.client.call('vehicle.select', { vehicle: this.key })
    for (const p of await this.client.call('params.list', { vehicle: this.key })) this.params.set(p.name, p)
  }
  async stop() {
    await this.host?.stop()
    await this.sitl?.stop()
    this.channel.port1.close()
    this.channel.port2.close()
  }
  async messages(): Promise<string[]> { return (await this.client.call('vehicle.messages', { vehicle: this.key })).map((m) => m.text) }
  async until(what: string, ok: () => boolean | Promise<boolean>, ms = 40_000) {
    const end = Date.now() + ms
    while (!(await ok())) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; messages: ${JSON.stringify((await this.messages()).slice(-8))}`)
      await sleep(40)
    }
  }
  async read(name: string): Promise<number> { return (await this.client.call('params.read', { vehicle: this.key, name })).value }
  /** Writes, and asks the vehicle itself what it has then. */
  async write(values: Write[]) {
    for (const { name } of values) if (!this.params.has(name)) await this.read(name)
    assert.deepEqual((await this.client.call('params.write', { vehicle: this.key, values })).filter((r) => !r.ok), [])
    for (const { name, value } of values) assert.ok(Math.abs((await this.read(name)) - Math.fround(value)) < 1e-4, name)
  }
}
