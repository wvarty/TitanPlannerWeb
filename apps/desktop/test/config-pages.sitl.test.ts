/** CONFIG's tuning, fence and file pages against ArduPilot: what they list is what the vehicle has, and what is written is read back. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { kindOf, limitsOf, shownCards, startsLocked, stillChanged, withChange, type Changes } from '@tgcs/core/tuning/changes.ts'
import { COPTER, PLANE, ROVER, type TuningPage } from '@tgcs/core/tuning/pages.ts'
import { shownSimple, simpleWrites } from '@tgcs/core/tuning/simple.ts'
import { nodeFeatures } from '@tgcs/outputs/index.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl, type Sitl, type SitlOptions } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
const setups: [string, SitlOptions, TuningPage, number][] = [
  ['copter', { vehicle: 'copter', speedup: 5 }, COPTER, 55],
  ['plane', { vehicle: 'plane', speedup: 5, params: { OSD_TYPE: 2, OSD5_ENABLE: 1 } }, PLANE, 33],
  ['quadplane', { vehicle: 'plane', speedup: 5, params: { Q_ENABLE: 1 } }, COPTER, 40],
  ['rover', { vehicle: 'rover', speedup: 5 }, ROVER, 15],
]
for (const [name, options, page, least] of setups) {
  const missing = await sitlMissing(options.vehicle)
  describe.skipIf(missing)(missing ? `${name}: SKIPPED, ${missing}` : name, () => {
    let sitl: Sitl, host: LinkHost, dir: string, vehicle: string, info: VehicleInfo
    let params: Map<string, Param>
    const channel = new MessageChannel()
    const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
    const write = async (changes: Changes) => {
      const results = await client.call('params.write', { vehicle, values: [...changes].map(([n, value]) => ({ name: n, value })) })
      expect(results.filter((r) => !r.ok)).toEqual([])
      // read again from the vehicle itself, not from what the write answered
      for (const [n, value] of changes) expect((await client.call('params.read', { vehicle, name: n })).value, n).toBeCloseTo(value, 4)
    }
    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), 'tgcs-cfg-'))
      sitl = await startSitl(options)
      host = new LinkHost(nodePlatform(), nodeFeatures)
      host.attach(portOf(channel.port1))
      await client.call('host.configure', { logDir: dir })
      info = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: true, readOnly: false })
      vehicle = info.key
      params = new Map((await client.call('params.list', { vehicle })).map((p) => [p.name, p]))
    }, 120_000)
    afterAll(async () => {
      await host.stop()
      await sitl.stop()
      channel.port1.close()
      rmSync(dir, { recursive: true, force: true })
    })

    it('every row of the tuning page is written, read back, and put back', async () => {
      const rows = shownCards(page, params).flatMap((c) => c.rows)
      expect(rows.length).toBeGreaterThanOrEqual(least)
      let changes: Changes = new Map()
      for (const shown of rows) {
        // a list or a tick turns on other things, and restarts some; its numbers are what is tuned
        if (shown.row.choice || shown.row.tick || /_ENABLE$|_TYPE$|_OPTIONS?$/.test(shown.param.name)) continue
        if (kindOf(shown, undefined).kind !== 'number') continue
        const { step } = limitsOf(shown, undefined), whole = shown.param.type < 9
        const by = Math.max(whole ? 1 : 0, (whole ? Math.round : (x: number) => x)(step * shown.scale))
        changes = withChange(changes, params, shown.param.name, shown.param.value + (shown.param.value === 100 ? -by : by), false) // 100 % is the most there is
      }
      expect(changes.size).toBeGreaterThan(least / 2)
      await write(changes)
      await write(new Map([...changes.keys()].map((n) => [n, params.get(n)!.value])))
    }, 240_000)

    it('with the lock, a change of roll is written to pitch too', async () => {
      const roll = name === 'copter' ? 'ATC_RAT_RLL_P' : name === 'plane' || name === 'rover' ? undefined : 'Q_A_RAT_RLL_P'
      if (roll === undefined) return expect(page.lock ?? false).toBe(false)
      expect(startsLocked(page, params)).toBe(true)
      const changes = withChange(new Map(), params, roll, 0.12, true)
      expect([...changes.keys()].sort()).toEqual([roll, roll.replace('RLL', 'PIT')].sort())
      await write(changes)
      for (const n of changes.keys()) params.set(n, { ...params.get(n)!, value: Math.fround(0.12) })
      expect(stillChanged(changes, params).size).toBe(0)
    })

    if (name === 'plane') {
      it("the OSD's slots of screens 5 and 6 are read, one is set, and read again", async () => {
        const slots = await client.call('osd.slots', { vehicle })
        expect(slots).toHaveLength(18)
        expect(slots.every((s) => s.name === '' || params.has(s.name))).toBe(true)
        const set = { screen: 5, index: 2, name: 'RLL_RATE_P', type: 0, min: 0.05, max: 0.5, increment: 0.01 }
        expect(await client.call('osd.setSlots', { vehicle, slots: [set] })).toEqual([{ screen: 5, index: 2, ok: true }])
        expect((await client.call('osd.slots', { vehicle })).find((s) => s.screen === 5 && s.index === 2)?.name).toBe('RLL_RATE_P')
      }, 60_000)
    }
    if (name === 'copter') {
      it("Basic Tuning's sliders set the gains that go with them", async () => {
        const items = shownSimple(params, () => undefined)
        expect(items.length).toBeGreaterThan(0)
        for (const { item } of items) {
          const now = params.get(item.name)!.value
          await write(new Map(simpleWrites(item, now * 1.1, params)))
        }
      }, 60_000)
      it('the fence: its kinds and limits, and back', async () => {
        const was = ['FENCE_TYPE', 'FENCE_ALT_MAX', 'FENCE_RADIUS', 'FENCE_ACTION'].map((n) => [n, params.get(n)!.value] as const)
        await write(new Map([['FENCE_TYPE', 3], ['FENCE_ALT_MAX', 80], ['FENCE_RADIUS', 250], ['FENCE_ACTION', 1]]))
        await write(new Map(was))
      })
      it('files: folder, upload with its checksum, list, rename, download and recursive deletion', async () => {
        const list = async (path: string) => (await client.call('ftp.list', { vehicle, path })).filter((f) => !/^\.\.?$/.test(f.name))
        await client.call('ftp.createDirectory', { vehicle, path: '/tgcs' })
        await client.call('ftp.createDirectory', { vehicle, path: '/tgcs/in' })
        const data = new Uint8Array(30_000).map((_, i) => (i * 7 + (i >> 8)) & 0xff)
        const seen: number[] = []
        await client.call('ftp.upload', { vehicle, path: '/tgcs/in/a.bin', data }, { onProgress: (p) => { seen.push(p.done) } })
        expect(seen.length).toBeGreaterThan(2)
        expect(await list('/tgcs/in')).toMatchObject([{ name: 'a.bin', isDirectory: false, size: data.length }])
        expect(readFileSync(join(sitl.dir, 'tgcs/in/a.bin')).equals(data)).toBe(true)
        const crc = await client.call('ftp.crc', { vehicle, path: '/tgcs/in/a.bin' })
        await client.call('ftp.rename', { vehicle, from: '/tgcs/in/a.bin', to: '/tgcs/in/b.bin' })
        expect(await client.call('ftp.crc', { vehicle, path: '/tgcs/in/b.bin' })).toBe(crc)

        await mkdir(join(sitl.dir, 'tgcs/in/deep'))
        writeFileSync(join(sitl.dir, 'tgcs/in/deep/c.txt'), 'hello')
        for (const burst of [true, false]) {
          const folder = mkdtempSync(join(dir, 'get-'))
          const { files, refused } = await client.call('ftp.download', { vehicle, folder, burst, items: [{ path: '/tgcs', isDirectory: true, size: 0 }] })
          expect(refused).toEqual([])
          expect(files).toHaveLength(2)
          expect(readFileSync(join(folder, 'tgcs/in/b.bin')).equals(data)).toBe(true)
          expect(readFileSync(join(folder, 'tgcs/in/deep/c.txt'), 'utf8')).toBe('hello')
        }
        await client.call('ftp.remove', { vehicle, path: '/tgcs', directory: true })
        expect((await list('/')).some((f) => f.name === 'tgcs')).toBe(false)
        await expect(client.call('ftp.list', { vehicle, path: '/tgcs' })).rejects.toThrow()
      }, 120_000)
      it('a download is stopped', async () => {
        // in a folder: the simulator lists no files of its top one
        await mkdir(join(sitl.dir, 'large'))
        writeFileSync(join(sitl.dir, 'large/big.bin'), new Uint8Array(20_000_000))
        const stop = new AbortController()
        const folder = mkdtempSync(join(dir, 'stop-'))
        await expect(client.call('ftp.download', { vehicle, folder, burst: true, items: [{ path: '/large/big.bin', isDirectory: false, size: 20_000_000 }] },
          { signal: stop.signal, onProgress: () => { stop.abort() } })).rejects.toThrow()
        // and the next thing works
        expect((await client.call('ftp.list', { vehicle, path: '/large' })).some((f) => f.name === 'big.bin')).toBe(true)
      }, 60_000)
    }
  })
}
