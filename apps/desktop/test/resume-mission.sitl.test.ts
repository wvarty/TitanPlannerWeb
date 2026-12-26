/** Resume Mission of the Actions tab, through the link host, on real ArduPilot: a copter flies on from the middle of its mission. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { linkMethods, type LinkEvents } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { resumeMission, stepsOn } from '../../../packages/ui/src/fly/actions/resume.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
const lat = -35.363261, lng = 149.16523
const item = (command: number, north: number, alt: number, p1 = 0): MissionItem => ({ command, frame: 3, p1, p2: 0, p3: 0, p4: 0, lat: command === 16 ? lat + north / 111_320 : 0, lng: command === 16 ? lng : 0, alt })

const missing = await sitlMissing('copter')
it.skipIf(missing)(missing ? `SKIPPED, ${missing}` : 'writes what is left of the mission, arms, takes off and flies it in Auto', async () => {
  const logs = mkdtempSync(join(tmpdir(), 'tgcs-logs-'))
  const sitl = await startSitl({ vehicle: 'copter', speedup: 10 })
  const host = new LinkHost(nodePlatform()), channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  const state: Record<string, unknown> = {}, modes = new Set<string>()
  let alt = 0, highest = 0, ready = false
  const until = async (what: string, ok: () => boolean, ms = 60_000) => {
    for (const end = Date.now() + ms; !ok();) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`)
      await new Promise((r) => setTimeout(r, 50))
    }
  }
  try {
    host.attach(portOf(channel.port1))
    client.on('state', ({ changed }) => {
      Object.assign(state, changed)
      if (typeof changed['mode'] === 'string') modes.add(changed['mode'])
    })
    client.on('message', ({ text }) => { ready ||= text.includes('is using GPS') })
    client.on('fast', (f) => {
      alt = f.alt
      highest = Math.max(highest, alt)
    })
    await client.call('host.configure', { logDir: logs })
    const { key: vehicle } = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: true, readOnly: false })
    // home, takeoff, waypoint, speed, jump back to the waypoint, and from 5 on: waypoint, return
    const mission = [{ ...item(16, 0, 584), frame: 0 }, item(22, 0, 15), item(16, 40, 15), item(178, 0, 0, 0), item(177, 0, 0, 2), item(16, 60, 20), item(20, 0, 0)]
    await until('it is ready to arm', () => ready && state['prearmstatus'] === true, 90_000)
    await client.call('mission.write', { vehicle, type: 0, items: mission })

    const told: string[] = []
    await resumeMission(stepsOn(client, vehicle, {
      signal: new AbortController().signal, onProgress: () => undefined, told: (s) => { told.push(s) },
      state: () => ({ mode: String(state['mode']), armed: state['armed'] === true, alt }),
    }), 5, true)
    expect(told).toEqual(['Reading the mission', 'Writing what is left of it', 'Changing to Guided', 'Arming', 'Taking off to 20 m', 'Changing to Auto'])
    expect([...modes].map((m) => m.toLowerCase())).toEqual(expect.arrayContaining(['guided', 'auto']))
    expect(highest).toBeGreaterThanOrEqual(18)
    const now = await client.call('mission.read', { vehicle, type: 0 })
    expect(now.slice(1).map((i) => i.command)).toEqual([22, 178, 16, 20])
    // the mission is flown to its end: home, and disarmed there
    await until('it is back on the ground', () => state['armed'] === false, 120_000)
  } finally {
    await host.stop()
    await sitl.stop()
    channel.port1.close()
    channel.port2.close()
    rmSync(logs, { recursive: true, force: true })
  }
})
