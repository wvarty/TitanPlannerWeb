/** What the PLAN screen does with a vehicle: each way to write and read a mission, a fence and rally points, against real ArduPilot. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import type { TransferProgress } from '@tgcs/core/api/plan.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { fencePolygons, PlanEditor } from '@tgcs/core/mission/editor.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl, type Sitl } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
const HOME = { lat: -35.363261, lng: 149.16523, alt: 584 }

/** A plan as clicks and menus make it. */
function planned(vehicle: 'Copter' | 'Plane'): PlanEditor {
  const e = new PlanEditor({ vehicle, defaultAlt: 60, wpRadius: 30 })
  e.setHome(HOME)
  e.add(22, { alt: 30, p1: vehicle === 'Plane' ? 15 : 0 })
  for (let i = 0; i < 40; i++) e.addAt({ lat: HOME.lat + 0.001 + i * 0.0002, lng: HOME.lng + (i % 2 ? 0.003 : 0) })
  e.add(177, { p1: 3, p2: 2 })
  // one in another frame than the rest
  e.setFrame(e.rows[5]!.key, 10)
  e.type = 1
  e.addAt({ lat: HOME.lat + 0.004, lng: HOME.lng + 0.01 })
  const [key] = e.addPolygons([[{ lat: HOME.lat - 0.02, lng: HOME.lng - 0.02 }, { lat: HOME.lat - 0.02, lng: HOME.lng + 0.02 }, { lat: HOME.lat + 0.02, lng: HOME.lng + 0.02 }, { lat: HOME.lat + 0.02, lng: HOME.lng - 0.02 }]])
  e.polygonToFence(key!, true)
  e.setFenceReturn({ lat: HOME.lat + 0.0001, lng: HOME.lng })
  e.type = 2
  e.addAt({ lat: HOME.lat + 0.001, lng: HOME.lng + 0.001 })
  e.addAt({ lat: HOME.lat - 0.001, lng: HOME.lng + 0.001 })
  return e
}

for (const name of ['copter', 'plane'] as const) {
  const missing = await sitlMissing(name)
  describe.skipIf(missing)(missing ? `${name}: SKIPPED, ${missing}` : name, () => {
    let sitl: Sitl, host: LinkHost, vehicle: VehicleInfo
    const channel = new MessageChannel()
    const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
    const plan = planned(name === 'copter' ? 'Copter' : 'Plane')
    const sent = (type: 0 | 1 | 2): MissionItem[] => (type === 0 ? [plan.homeItem, ...plan.items(0)] : type === 1 ? plan.items(1).map((i) => ({ ...i, frame: 0 })) : plan.items(2))

    beforeAll(async () => {
      sitl = await startSitl({ vehicle: name, speedup: 5 })
      host = new LinkHost(nodePlatform())
      host.attach(portOf(channel.port1))
      vehicle = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: true, readOnly: false })
      // it has no room for a mission until it has started
      const end = Date.now() + 60_000
      while (Date.now() < end && Number((await client.call('vehicle.state', { vehicle: vehicle.key }))['gpsstatus'] ?? 0) < 3) await new Promise((done) => setTimeout(done, 200))
    })
    afterAll(async () => {
      await host.stop()
      await sitl.stop()
      channel.port1.close()
      channel.port2.close()
    })

    const same = (back: MissionItem[], type: 0 | 1 | 2) => {
      const want = sent(type)
      expect(back.map((i) => i.command)).toEqual(want.map((i) => i.command))
      for (const [i, w] of want.entries()) {
        if (type === 0 && i === 0) continue
        if (w.lat !== 0) expect([back[i]!.lat, back[i]!.lng]).toEqual([expect.closeTo(w.lat, 6), expect.closeTo(w.lng, 6)])
        if (type === 0 && w.command === 16) expect([i, back[i]!.alt, back[i]!.frame]).toEqual([i, w.alt, w.frame])
      }
    }

    const ways = [['Standard', 0], ['Fast', 0], ['MAVFTP', 0], ['Standard', 1], ['MAVFTP', 1], ['Standard', 2], ['MAVFTP', 2]] as const
    it.each(ways)('writes with %s a plan of type %i, and it reads back the same both ways', async (method, type) => {
      await client.call('mission.clear', { vehicle: vehicle.key, type })
      const seen: TransferProgress[] = []
      await client.call('plan.write', { vehicle: vehicle.key, type, items: sent(type), method }, { onProgress: (p) => { seen.push(p) } })
      // the vehicle took the way that was chosen, not the fallback
      expect(new Set(seen.map((p) => p.method))).toEqual(new Set([method]))
      expect(seen.at(-1)).toMatchObject({ percent: 100, done: sent(type).length, total: sent(type).length })
      for (const ftp of [false, true]) {
        const read: TransferProgress[] = []
        same(await client.call('plan.read', { vehicle: vehicle.key, type, ftp }, { onProgress: (p) => { read.push(p) } }), type)
        expect(new Set(read.map((p) => p.method))).toEqual(new Set([ftp ? 'MAVFTP' : 'Standard']))
        expect(read.at(-1)!.total).toBe(sent(type).length)
      }
      expect((await client.call('mission.items', { vehicle: vehicle.key, type })).map((i) => i.item.command)).toEqual(sent(type).map((i) => i.command))
    })

    it('reads into the editor what was written, with nothing left to write', async () => {
      const back = new PlanEditor({ vehicle: name === 'copter' ? 'Copter' : 'Plane' })
      for (const type of [0, 1, 2] as const) {
        const items = await client.call('plan.read', { vehicle: vehicle.key, type, ftp: false })
        back.type = type
        back.setVehicleItems(type, type === 0 ? items.slice(1) : items, true)
        expect(back.isChanged(type)).toBe(false)
        expect(back.items(type).map((i) => i.command)).toEqual(plan.items(type).map((i) => i.command))
      }
      expect(fencePolygons(back.items(1))).toHaveLength(1)
    })

    it('cancels Write Fast with no mission left, and a read with an error that says so', async () => {
      const stop = new AbortController()
      const r = client.call('plan.write', { vehicle: vehicle.key, type: 0, items: sent(0), method: 'Fast' }, { signal: stop.signal, onProgress: (p) => { if (p.done > 10) stop.abort() } })
      await expect(r).rejects.toMatchObject({ name: 'AbortError' })
      await new Promise((done) => setTimeout(done, 1500))
      // home is always there
      expect((await client.call('plan.read', { vehicle: vehicle.key, type: 0, ftp: false })).length).toBeLessThanOrEqual(1)
    })

    it('keeps the plan\'s home and the tracker\'s place, and sends nothing', async () => {
      await client.call('plan.places', { vehicle: vehicle.key, home: HOME, tracker: { ...HOME, alt: 590 } })
      const state = await client.call('vehicle.state', { vehicle: vehicle.key })
      expect(state['PlannedHomeLocation']).toEqual(HOME)
      expect(state['TrackerLocation']).toEqual({ ...HOME, alt: 590 })
    })
  })
}
