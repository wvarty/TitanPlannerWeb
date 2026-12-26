/** A real flight, its log downloaded over MAVLink and read back through the services: the same bytes as on the vehicle's disk. */
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import type { VehicleLog } from '@tgcs/core/api/logs.ts'
import { servicesMethods, type ServicesEvents } from '@tgcs/core/api/services.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { ServicesHost } from '@tgcs/services/index.ts'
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
const HOME = { lat: -35.363261, lng: 149.16523 }
const item = (command: number, lat: number, lng: number, alt: number): MissionItem => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat, lng, alt })

const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `dataflash logs: SKIPPED, ${missing}` : 'dataflash logs', () => {
  let sitl: Sitl, host: LinkHost, services: ServicesHost, dir: string, v: VehicleInfo, logs: VehicleLog[]
  const a = new MessageChannel()
  const b = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(a.port2))
  const files = createClient<typeof servicesMethods, ServicesEvents>(portOf(b.port2))
  const state: Record<string, unknown> = {}
  const until = async (what: string, ok: () => boolean, ms = 60_000) => {
    const end = Date.now() + ms
    while (!ok()) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; messages: ${JSON.stringify((await client.call('vehicle.messages', { vehicle: v.key })).slice(-8).map((m) => m.text))}`)
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'tgcs-dataflash-'))
    // AUTO_OPTIONS: it may be armed and take off in AUTO. INS_LOG_BAT_MASK: batches of the first IMU, for the FFT.
    sitl = await startSitl({ vehicle: 'copter', speedup: 10, params: { AUTO_OPTIONS: 3, INS_LOG_BAT_MASK: 1 } })
    host = new LinkHost(nodePlatform())
    host.attach(portOf(a.port1))
    services = new ServicesHost({ dataDir: join(dir, 'data'), logDir: join(dir, 'logs') })
    services.attach(portOf(b.port1))
    client.on('state', ({ changed }) => { Object.assign(state, changed) })
    await client.call('host.configure', { logDir: join(dir, 'logs') })
    v = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: true, readOnly: false })
  })
  afterAll(async () => {
    await host?.stop()
    await services?.stop()
    await sitl?.stop()
    for (const c of [a, b]) c.port1.close()
    if (!process.env['TGCS_KEEP_LOGS']) rmSync(dir, { recursive: true, force: true })
  })

  it('flies a mission, and does not list logs meanwhile', async () => {
    await until('there is a GPS fix', () => Number(state['gpsstatus']) >= 3)
    await client.call('mission.write', { vehicle: v.key, type: 0, items: [item(16, 0, 0, 0), item(22, 0, 0, 25), item(16, HOME.lat + 0.0008, HOME.lng, 30), item(16, HOME.lat + 0.0008, HOME.lng + 0.001, 30), item(20, 0, 0, 0)] })
    const until_ = async (call: () => Promise<{ outcome: string }>) => {
      for (let i = 0; i < 80; i++) {
        if ((await call()).outcome === 'accepted') return
        await new Promise((r) => setTimeout(r, 500))
      }
      throw new Error('never accepted')
    }
    await until_(() => client.call('vehicle.setMode', { vehicle: v.key, mode: 'Auto' }))
    await until_(() => client.call('vehicle.arm', { vehicle: v.key, arm: true, force: false }))
    await until('it is armed', () => state['armed'] === true)
    await expect(client.call('dataflash.list', { vehicle: v.key })).rejects.toThrow('Disarm the vehicle to list its logs.')
    await until('it flew the mission and landed', () => state['armed'] === false, 120_000)
  })

  it('lists and downloads it, stopped once on the way: the same bytes', async () => {
    // the vehicle closes its log a while after it lands
    await new Promise((r) => setTimeout(r, 3000))
    logs = await client.call('dataflash.list', { vehicle: v.key })
    expect(logs.length).toBeGreaterThan(0)
    const log = logs.at(-1)!
    expect(log.size).toBeGreaterThan(500_000)
    expect(Math.abs(log.time! - Date.now())).toBeLessThan(86_400_000)
    const stop = new AbortController()
    await expect(client.call('dataflash.download', { vehicle: v.key, ...log }, { signal: stop.signal, onProgress: (p) => { if (p.received > 200_000) stop.abort() } })).rejects.toThrow()
    expect((await client.call('dataflash.list', { vehicle: v.key })).at(-1)).toMatchObject({ id: log.id, partial: true })
    const first: number[] = []
    const r = await client.call('dataflash.download', { vehicle: v.key, ...log }, { onProgress: (p) => { first.push(p.received) } })
    expect(first[0]).toBeGreaterThan(100_000)
    const there = readFileSync(join(sitl.dir, 'logs', `${String(log.id).padStart(8, '0')}.BIN`))
    const here = readFileSync(r.path)
    expect(here.length).toBe(r.size)
    expect(Buffer.compare(here, there.subarray(0, here.length))).toBe(0)
    expect(there.length - here.length).toBeLessThan(5000)
    expect(basename(r.path)).toMatch(/^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.bin$/)
    expect(readdirSync(join(dir, 'logs', 'QUADROTOR', '1'))).toEqual([basename(r.path)])
    console.log(`log ${log.id}: ${r.size} bytes in ${r.seconds} s, ${there.length} on the vehicle`)
    if (process.env['TGCS_KEEP_LOGS']) copyFileSync(r.path, process.env['TGCS_KEEP_LOGS'])
  })

  it('opens it: modes, events, the track, the mission and graphs', async () => {
    const path = join(dir, 'logs', 'QUADROTOR', '1', readdirSync(join(dir, 'logs', 'QUADROTOR', '1'))[0]!)
    const log = await files.call('logs.open', { path })
    expect(log).toMatchObject({ kind: 'bin', skipped: 0, firmware: 'ArduCopter2' })
    expect(log.version).toMatch(/^ArduCopter V/)
    const { id } = log
    expect((await files.call('logs.modes', { id })).map((m) => m.name)).toEqual(expect.arrayContaining(['Auto']))
    const armed = (await files.call('logs.events', { id })).filter((e) => e.armed !== undefined)
    expect(armed.map((e) => e.armed)).toEqual([true, false])
    const map = await files.call('logs.map', { id, most: 500 })
    expect(map.tracks.map((t) => t.source)).toEqual(expect.arrayContaining(['GPS[0]', 'POS']))
    expect(map.tracks[0]!.points.every((p) => Math.abs(p.lat - HOME.lat) < 0.01)).toBe(true)
    expect(map.missions.at(-1)!.map((c) => c.command)).toEqual([16, 22, 16, 16, 20])
    expect((await files.call('logs.params', { id })).find((p) => p.name === 'AUTO_OPTIONS')).toMatchObject({ value: 3 })
    const { series } = await files.call('logs.series', { id, width: 400, items: [{ type: 'CTUN', field: 'Alt' }, { type: 'IMU[0]', field: 'AccZ' }, { expression: 'earth_accel_df(IMU[0],ATT).z' }, { type: 'NOPE', field: 'X' }] })
    expect(series[0]!.stats.max).toBeGreaterThan(25)
    expect(series[0]).toMatchObject({ unit: 'm' })
    expect(series[1]!.stats.mean).toBeCloseTo(-9.8, 0)
    expect(series[2]!.stats.mean).toBeCloseTo(-9.8, 0)
    expect(series[3]!.error).toBe('The log has no NOPE messages')
    expect(series[1]!.x.length).toBeLessThanOrEqual(1608)
    const row = (await files.call('logs.rowAt', { id, types: ['MODE'], timeMs: armed[1]!.timeMs })).row
    const page = await files.call('logs.rows', { id, types: ['MODE'], from: row, count: 5 })
    expect(page.rows.every((r) => r.type === 'MODE')).toBe(true)
    expect((await files.call('logs.presets', { id, all: false })).length).toBeGreaterThan(50)
    await files.call('logs.close', { id })
    await expect(files.call('logs.modes', { id })).rejects.toThrow('not open')
  })

  it('erases them when asked', async () => {
    await client.call('dataflash.erase', { vehicle: v.key })
    let left = logs.length
    for (let i = 0; i < 20 && left >= logs.length; i++) {
      await new Promise((r) => setTimeout(r, 500))
      left = (await client.call('dataflash.list', { vehicle: v.key }).catch(() => logs)).length
    }
    expect(left).toBeLessThan(logs.length + 1)
    expect(readdirSync(join(sitl.dir, 'logs')).filter((n) => n.endsWith('.BIN') && readFileSync(join(sitl.dir, 'logs', n)).length > 400_000)).toEqual([])
  })
})
