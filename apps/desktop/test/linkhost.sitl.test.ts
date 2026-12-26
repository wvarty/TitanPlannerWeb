/** The link host over its rpc, real sockets and real ArduPilot: what the app does when someone connects and flies. */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type FastState, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl, type Sitl, type SitlVehicle } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})

const item = (command: number, lat: number, lng: number, alt: number, p: number[] = []): MissionItem =>
  ({ command, frame: 3, p1: p[0] ?? 0, p2: p[1] ?? 0, p3: p[2] ?? 0, p4: p[3] ?? 0, lat, lng, alt })
const HOME = { lat: -35.363261, lng: 149.16523 }

const setups: [SitlVehicle, { modes: string[]; type: string }][] = [
  ['copter', { modes: ['Loiter', 'Guided'], type: 'ArduCopter2' }],
  ['plane', { modes: ['FBWA', 'Loiter'], type: 'ArduPlane' }],
]
for (const [name, expected] of setups) {
  const missing = await sitlMissing(name)
  describe.skipIf(missing)(missing ? `${name}: SKIPPED, ${missing}` : name, () => {
    let sitl: Sitl, host: LinkHost, logs: string, vehicle: VehicleInfo
    const channel = new MessageChannel()
    const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
    const state: Record<string, unknown> = {}
    const fast: FastState[] = []
    const progress: string[] = []
    const until = async (what: string, ok: () => boolean, ms = 60_000) => {
      const end = Date.now() + ms
      while (!ok()) {
        if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; messages: ${JSON.stringify((await client.call('vehicle.messages', { vehicle: vehicle.key })).slice(-8).map((m) => m.text))}`)
        await new Promise((r) => setTimeout(r, 50))
      }
    }

    beforeAll(async () => {
      logs = mkdtempSync(join(tmpdir(), 'tgcs-logs-'))
      sitl = await startSitl({ vehicle: name, speedup: 10 })
      host = new LinkHost(nodePlatform())
      host.attach(portOf(channel.port1))
      client.on('state', ({ changed }) => { Object.assign(state, changed) })
      client.on('fast', (f) => { fast.push(f) })
      await client.call('host.configure', { logDir: logs })
      vehicle = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: true, readOnly: false },
        { onProgress: (p) => { progress.push(p.text) } })
    })
    afterAll(async () => {
      await host.stop()
      await sitl.stop()
      channel.port1.close()
      channel.port2.close()
      rmSync(logs, { recursive: true, force: true })
    })

    it('connects and loads the parameters over MAVFTP', async () => {
      expect(vehicle).toMatchObject({ sysid: 1, compid: 1, firmware: expected.type })
      expect(progress.some((t) => t.startsWith('Getting Param MAVFTP'))).toBe(true)
      const params = await client.call('params.list', { vehicle: vehicle.key })
      expect(params.length).toBeGreaterThan(900)
      expect(params.some((p) => p.defaultValue !== undefined)).toBe(true)
    })

    it('writes a parameter and reads it back', async () => {
      const [r] = await client.call('params.write', { vehicle: vehicle.key, values: [{ name: 'WP_RADIUS_NOPE', value: 1 }] })
      expect(r).toMatchObject({ name: 'WP_RADIUS_NOPE', ok: false })
      const old = await client.call('params.read', { vehicle: vehicle.key, name: 'SR0_EXTRA3' }).catch(() => undefined)
      const target = old ? 'SR0_EXTRA3' : 'RC5_TRIM'
      const result = await client.call('params.write', { vehicle: vehicle.key, values: [{ name: target, value: 1333 }] })
      expect(result).toEqual([{ name: target, ok: true, value: 1333 }])
      expect((await client.call('params.read', { vehicle: vehicle.key, name: target })).value).toBe(1333)
    })

    it('publishes the state', async () => {
      await until('there is a GPS fix', () => Number(state['gpsstatus']) >= 3)
      expect(state['lat']).toBeCloseTo(HOME.lat, 3)
      expect(state['lng']).toBeCloseTo(HOME.lng, 3)
      expect(state['battery_voltage']).toBeGreaterThan(10)
      expect(fast.length).toBeGreaterThan(5)
      expect((await client.call('inspector.rates', { vehicle: vehicle.key })).map((r) => r.name)).toEqual(expect.arrayContaining(['HEARTBEAT', 'ATTITUDE', 'GLOBAL_POSITION_INT']))
    })

    // after the GPS fix: while it starts up, the vehicle sets some itself (gyro offsets, INS_ACC_ID)
    it('loads the same parameters by message', async () => {
      const loads: LinkEvents['paramsLoaded'][] = [], off = client.on('paramsLoaded', (l) => { loads.push(l) }), began = Date.now()
      await client.call('host.configure', { useMavFtpParams: false })
      const byMessage = await client.call('params.refresh', { vehicle: vehicle.key })
      await client.call('host.configure', { useMavFtpParams: true })
      const byFtp = new Map((await client.call('params.refresh', { vehicle: vehicle.key })).map((p) => [p.name, p.value]))
      expect(byMessage.length).toBe(byFtp.size)
      off()
      expect(loads.map((l) => [l.key, l.by, l.count])).toEqual([[vehicle.key, 'messages', byMessage.length], [vehicle.key, 'mavftp', byFtp.size]])
      expect(loads.every((l) => l.ms > 0)).toBe(true)
      expect(loads[0]!.ms + loads[1]!.ms).toBeLessThanOrEqual(Date.now() - began + 1)
      expect(byMessage.filter((p) => p.value !== byFtp.get(p.name) && !p.name.startsWith('STAT_')).map((p) => [p.name, p.value, byFtp.get(p.name)])).toEqual([])
    })

    it('changes mode and reports the answer', async () => {
      const names = (await client.call('vehicle.modes', { vehicle: vehicle.key })).map((m) => m.name)
      expect(names).toEqual(expect.arrayContaining(expected.modes))
      for (const mode of expected.modes) {
        await until('the EKF will take it', () => Number(state['ekfstatus']) < 0.5 && Number(state['gpsstatus']) >= 3)
        let r = await client.call('vehicle.setMode', { vehicle: vehicle.key, mode })
        for (let i = 0; r.outcome !== 'accepted' && i < 30; i++) {
          await new Promise((done) => setTimeout(done, 500))
          r = await client.call('vehicle.setMode', { vehicle: vehicle.key, mode })
        }
        expect(r.outcome).toBe('accepted')
        await until(`the mode is ${mode}`, () => state['mode'] === mode, 10_000)
      }
    })

    it.each([
      [0, 'mission', [item(16, 0, 0, 0), item(22, 0, 0, 30), item(16, HOME.lat + 0.002, HOME.lng, 50), item(177, 0, 0, 0, [2, 3]), item(16, HOME.lat, HOME.lng + 0.002, 60, [5]), item(20, 0, 0, 0)]],
      [1, 'fence', [0, 1, 2, 3].map((i) => item(5001, HOME.lat + (i < 2 ? -0.01 : 0.01), HOME.lng + (i === 0 || i === 3 ? -0.01 : 0.01), 0, [4]))],
      [2, 'rally', [item(5100, HOME.lat + 0.001, HOME.lng + 0.001, 40)]],
    ] as const)('writes type %i (%s) and reads the same back', async (type, _, items) => {
      await client.call('mission.write', { vehicle: vehicle.key, type, items: [...items] })
      const back = await client.call('mission.read', { vehicle: vehicle.key, type })
      expect(back.map((i) => i.command)).toEqual(items.map((i) => i.command))
      // a mission's first item is home, which the vehicle fills in itself
      for (const [i, sent] of items.entries()) {
        if (type === 0 && i === 0) continue
        expect(back[i]!.lat).toBeCloseTo(sent.lat, 6)
        expect(back[i]!.lng).toBeCloseTo(sent.lng, 6)
        if (type !== 1) expect(back[i]!.alt).toBeCloseTo(sent.alt, 2)
        // Plane keeps no delay for a waypoint
        if (!(name === 'plane' && sent.command === 16)) expect(back[i]!.p1).toBe(sent.p1)
      }
      expect(await client.call('mission.clear', { vehicle: vehicle.key, type })).toMatchObject({ outcome: 'accepted' })
      const left = await client.call('mission.read', { vehicle: vehicle.key, type })
      expect(left.length).toBeLessThanOrEqual(type === 0 ? 1 : 0)
    })

    it('refuses to arm when the vehicle does, then arms, and disarms', async () => {
      if (name === 'copter') {
        await client.call('vehicle.setMode', { vehicle: vehicle.key, mode: 'Stabilize' })
        await until('the mode is Stabilize', () => state['mode'] === 'Stabilize')
      }
      let r = await client.call('vehicle.arm', { vehicle: vehicle.key, arm: true, force: false })
      for (let i = 0; r.outcome !== 'accepted' && i < 60; i++) {
        expect(r.outcome).toBe('rejected')
        await new Promise((done) => setTimeout(done, 1000))
        r = await client.call('vehicle.arm', { vehicle: vehicle.key, arm: true, force: false })
      }
      expect(r).toMatchObject({ outcome: 'accepted' })
      await until('it is armed', () => state['armed'] === true)
      expect(await client.call('vehicle.arm', { vehicle: vehicle.key, arm: false, force: false })).toMatchObject({ outcome: 'accepted' })
      await until('it is disarmed', () => state['armed'] === false)
    })

    it('reports a command the vehicle does not know', async () => {
      const r = await client.call('vehicle.command', { vehicle: vehicle.key, command: 31999, params: [], requireAck: true })
      expect(r.outcome).not.toBe('accepted')
    })

    it('sets home where it is told, and keeps what it knows of the mission', async () => {
      const at = { lat: HOME.lat + 0.0002, lng: HOME.lng + 0.0003 }
      const set = (lat: number, lng: number) => client.call('vehicle.commandInt', {
        vehicle: vehicle.key, command: 179, frame: 0, params: [0, 0, 0, 0], x: Math.trunc(lat * 1e7), y: Math.trunc(lng * 1e7), z: 584,
      })
      expect((await set(at.lat, at.lng)).outcome).toBe('accepted')
      const home = await client.call('vehicle.getHome', { vehicle: vehicle.key })
      expect([home.lat, home.lng]).toEqual([expect.closeTo(at.lat, 6), expect.closeTo(at.lng, 6)])
      expect((await set(HOME.lat, HOME.lng)).outcome).toBe('accepted')
      await client.call('vehicle.getHome', { vehicle: vehicle.key })
      const read = await client.call('mission.read', { vehicle: vehicle.key, type: 0 })
      expect((await client.call('mission.items', { vehicle: vehicle.key, type: 0 })).map((i) => i.item)).toEqual(read)
    })

    it('watches messages and reads files over MAVFTP', async () => {
      const seen: string[] = []
      const off = client.on('watched', (m) => { seen.push(m.name) })
      await client.call('inspector.watch', { vehicle: vehicle.key, names: ['ATTITUDE'], hz: 5, watcher: 'test' })
      await until('ATTITUDE has come', () => seen.length > 2)
      await client.call('inspector.watch', { vehicle: vehicle.key, names: [], hz: 5, watcher: 'test' })
      off()
      expect(new Set(seen)).toEqual(new Set(['ATTITUDE']))
      expect((await client.call('ftp.list', { vehicle: vehicle.key, path: '@SYS' })).map((f) => f.name)).toContain('uarts.txt')
      expect(new TextDecoder().decode(await client.call('ftp.read', { vehicle: vehicle.key, path: '@SYS/uarts.txt' }))).toContain('SERIAL0')
    })

    it.runIf(name === 'copter')('takes off, flies where it is told, changes altitude, flies a mission and comes home', async () => {
      const v = vehicle.key
      const go = { lat: HOME.lat + 0.0005, lng: HOME.lng + 0.0005 }
      const near = (to: { lat: number; lng: number }) => Math.abs(Number(state['lat']) - to.lat) < 5e-5 && Math.abs(Number(state['lng']) - to.lng) < 5e-5
      const arm = async () => {
        for (let i = 0; state['armed'] !== true && i < 30; i++) {
          await client.call('vehicle.arm', { vehicle: v, arm: true, force: false })
          await new Promise((r) => setTimeout(r, 300))
        }
      }
      expect((await client.call('vehicle.setMode', { vehicle: v, mode: 'Guided' })).outcome).toBe('accepted')
      await arm()
      expect((await client.call('vehicle.command', { vehicle: v, command: 22, params: [0, 0, 0, 0, 0, 0, 20], requireAck: true })).outcome).toBe('accepted')
      await until('it is at 20 m', () => Number(state['alt']) > 19)
      await client.call('vehicle.guided', { vehicle: v, ...go, alt: 25, frame: 3 })
      await until('it is where it was sent', () => near(go) && Number(state['alt']) > 24)
      expect((await client.call('vehicle.list', {}))[0]!.guided).toMatchObject({ alt: 25, frame: 3 })
      // Set Altitude (a mission item with current 3) is accepted and ignored by ArduCopter, in TP too
      await client.call('vehicle.guided', { vehicle: v, ...go, alt: 35, frame: 3 })
      await until('it is at 35 m', () => Number(state['alt']) > 34)

      const last = { lat: HOME.lat + 0.001, lng: HOME.lng }
      await client.call('mission.write', { vehicle: v, type: 0, items: [item(16, 0, 0, 0), item(22, 0, 0, 30), item(16, go.lat, go.lng, 30), item(16, last.lat, last.lng, 30), item(20, 0, 0, 0)] })
      expect((await client.call('vehicle.setMode', { vehicle: v, mode: 'Auto' })).outcome).toBe('accepted')
      expect((await client.call('vehicle.setWPCurrent', { vehicle: v, seq: 3 })).outcome).toBe('accepted')
      await until('the last waypoint is reached', () => near(last))
      await until('it has landed and disarmed', () => state['armed'] === false, 120_000)
      expect(Number(state['lat'])).toBeCloseTo(HOME.lat, 4)
      expect((await client.call('vehicle.messages', { vehicle: v })).some((m) => m.text.includes('Reached command #3'))).toBe(true)
    })

    it.runIf(name === 'plane')('takes off, flies to a point in Guided and takes a new altitude', async () => {
      const v = vehicle.key
      expect((await client.call('vehicle.setMode', { vehicle: v, mode: 'Takeoff' })).outcome).toBe('accepted')
      for (let i = 0; state['armed'] !== true && i < 30; i++) {
        await client.call('vehicle.arm', { vehicle: v, arm: true, force: false })
        await new Promise((r) => setTimeout(r, 300))
      }
      await until('it has climbed', () => Number(state['alt']) > 40)
      await client.call('vehicle.guided', { vehicle: v, lat: HOME.lat + 0.01, lng: HOME.lng, alt: 100, frame: 3 })
      await until('the mode is Guided', () => state['mode'] === 'Guided', 10_000)
      await until('it nears 100 m', () => Math.abs(Number(state['alt']) - 100) < 8)
      expect(await client.call('vehicle.setAlt', { vehicle: v, alt: 130 })).toMatchObject({ outcome: 'accepted' })
      // the target drawn on the map follows
      expect((await client.call('vehicle.list', {}))[0]!.guided).toMatchObject({ alt: 130, lat: HOME.lat + 0.01 })
      await until('it nears 130 m', () => Math.abs(Number(state['alt']) - 130) < 8)
      expect((await client.call('vehicle.command', { vehicle: v, command: 178, params: [0, 18], requireAck: true })).outcome).toBe('accepted')
      expect((await client.call('vehicle.arm', { vehicle: v, arm: false, force: true })).outcome).toBe('accepted')
    })

    it('keeps a .tlog that plays back, and the raw bytes beside it', async () => {
      const file = (await client.call('link.list', {}))[0]!.tlog!
      const last = { lat: state['lat'], lng: state['lng'] }
      await client.call('link.disconnect', { linkId: vehicle.linkId })
      expect(await client.call('vehicle.list', {})).toEqual([])
      await new Promise((r) => setTimeout(r, 200))
      expect(readdirSync(logs).map((f) => f.slice(-5)).sort()).toEqual(['.rlog', '.tlog'])
      const raw = readFileSync(file.replace('.tlog', '.rlog'))
      expect(raw[0] === 0xfd || raw.includes(0xfd)).toBe(true)

      const info = await client.call('playback.open', { file })
      expect(info.end - info.start).toBeGreaterThan(2000)
      await client.call('playback.set', { linkId: info.linkId, seek: info.end - 1000 })
      for (const k of Object.keys(state)) delete state[k]
      await client.call('playback.set', { linkId: info.linkId, playing: true, speed: 10 })
      await until('the log has played', () => state['lat'] !== undefined && Number(state['lat']) !== 0, 15_000)
      expect(state['lat']).toBeCloseTo(Number(last.lat), 3)
      expect(state['lng']).toBeCloseTo(Number(last.lng), 3)
    })
  })
}
