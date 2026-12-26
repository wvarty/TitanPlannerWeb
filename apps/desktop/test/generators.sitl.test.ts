/** PLAN's generators and the stacked orbit on real ArduPilot: what it is given, and what it then has. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type FastState, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { circleSurvey, splineCircle } from '@tgcs/core/grid/circles.ts'
import { FACE_MAP_DEFAULTS, faceMission, facePasses } from '@tgcs/core/grid/face-map.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { layOutAutoland, recognizeAutoland } from '@tgcs/core/mission/autoland.ts'
import { CAMERAS } from '@tgcs/core/mission/cameras.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { planStackedOrbit } from '@tgcs/core/mission/stacked-orbit.ts'
import { SURVEY_DEFAULTS, surveyMission } from '@tgcs/core/mission/survey-mission.ts'
import { cameraSpacing, surveyPoints } from '@tgcs/core/mission/survey.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { sendStack, type Orbiter, type Plane } from '../../../packages/ui/src/fly/stacked-orbit/orbit.ts'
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
const HOME = { lat: -35.363261, lng: 149.16523, alt: 584 }
const home: MissionItem = { command: 16, frame: 0, p1: 0, p2: 0, p3: 0, p4: 0, ...HOME }
const area = [{ lat: -35.3650, lng: 149.1635 }, { lat: -35.3612, lng: 149.1640 }, { lat: -35.3615, lng: 149.1690 }, { lat: -35.3652, lng: 149.1680 }]
const camera = CAMERAS[0]!

function flying(name: SitlVehicle, speedup: number) {
  const s = { state: {} as Record<string, unknown>, fast: undefined as FastState | undefined, client: undefined as unknown as ReturnType<typeof createClient<typeof linkMethods, LinkEvents>>, vehicle: undefined as unknown as VehicleInfo }
  let sitl: Sitl, host: LinkHost, logs: string
  const channel = new MessageChannel()
  beforeAll(async () => {
    logs = mkdtempSync(join(tmpdir(), 'tgcs-logs-'))
    sitl = await startSitl({ vehicle: name, speedup })
    host = new LinkHost(nodePlatform())
    host.attach(portOf(channel.port1))
    s.client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
    s.client.on('state', ({ changed }) => { Object.assign(s.state, changed) })
    s.client.on('fast', (f) => { s.fast = f })
    await s.client.call('host.configure', { logDir: logs })
    s.vehicle = await s.client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: false, readOnly: false })
    // just started, it has no room for a mission yet
    await until('it takes a mission', () => s.client.call('mission.write', { vehicle: s.vehicle.key, type: 0, items: [home, { ...home, frame: 3, alt: 30 }] }).then(() => true, () => false))
  })
  afterAll(async () => {
    await host.stop()
    await sitl.stop()
    channel.port1.close()
    channel.port2.close()
    rmSync(logs, { recursive: true, force: true })
  })
  return s
}
const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 90_000) => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}
/** Writes them, reads them back, and says how they differ beyond what the wire rounds. */
async function roundTrip(s: ReturnType<typeof flying>, items: readonly MissionItem[]): Promise<string[]> {
  const sent = [home, ...items]
  await s.client.call('mission.write', { vehicle: s.vehicle.key, type: 0, items: sent })
  const back = await s.client.call('mission.read', { vehicle: s.vehicle.key, type: 0 })
  if (back.length !== sent.length) return [`${back.length} rows of ${sent.length}`]
  return sent.flatMap((a, i) => {
    const b = back[i]!
    if (i === 0) return []
    const differs = a.command !== b.command || (['p1', 'p2', 'p3', 'p4', 'alt'] as const).some((k) => Math.abs(a[k] - b[k]) > 0.02) || Math.abs(a.lat - b.lat) > 2e-7 || Math.abs(a.lng - b.lng) > 2e-7
    return differs ? [`${i}: ${JSON.stringify(a)} came back as ${JSON.stringify(b)}`] : []
  })
}

const noCopter = await sitlMissing('copter')
describe.skipIf(noCopter)(noCopter ? `copter: SKIPPED, ${noCopter}` : 'copter', () => {
  const s = flying('copter', 5)
  it('a survey is written and comes back as it was made', async () => {
    const set = { ...SURVEY_DEFAULTS, camera: camera.name, setSpeed: true, ...cameraSpacing(camera, 100, 50, 60) }
    const { items } = surveyMission(surveyPoints(area, set), set, { frame: 3, home: HOME, speedAfter: 5 })
    expect(items.length).toBeGreaterThan(30)
    expect(await roundTrip(s, items)).toEqual([])
  })
  it('a survey split into flights has its jumps to each takeoff', async () => {
    const set = { ...SURVEY_DEFAULTS, flights: 2 }
    const { items, jumps } = surveyMission(surveyPoints(area, set), set, { frame: 3, home: HOME })
    const all = [...jumps, ...items]
    expect(jumps).toHaveLength(2)
    for (const j of jumps) expect(all[j.p1 - 1]!.command).toBe(22)
    expect(await roundTrip(s, all)).toEqual([])
  })
  it('so are a spline circle, a circle survey and a face map', async () => {
    expect(await roundTrip(s, splineCircle(HOME, { radius: 50, min: 5, max: 20, step: 5, start: 0, frame: 3 }))).toEqual([])
    expect(await roundTrip(s, circleSurvey(HOME, { low: 10, high: 14, separation: 2, radius: 20, photos: 12, start: 0, frame: 3 }))).toEqual([])
    const face = { ...FACE_MAP_DEFAULTS, benches: 2 }
    expect(await roundTrip(s, faceMission(facePasses(area.slice(0, 2), face, camera), face, camera, { frame: 3, home: HOME }).items)).toEqual([])
  })
})

const noPlane = await sitlMissing('plane')
describe.skipIf(noPlane)(noPlane ? `plane: SKIPPED, ${noPlane}` : 'plane', () => {
  const s = flying('plane', 10)
  it('an autoland comes back from the vehicle as one', async () => {
    const layout = layOutAutoland(HOME, { heading: 254, loiterRadius: 80 })
    await s.client.call('mission.write', { vehicle: s.vehicle.key, type: 0, items: [home, ...layout.rows] })
    const back = await s.client.call('mission.read', { vehicle: s.vehicle.key, type: 0 })
    expect(recognizeAutoland(back, 1)?.params.heading).toBeCloseTo(254, 0)
    await s.client.call('mission.clear', { vehicle: s.vehicle.key, type: 0 })
  })
  it('a plane in the air goes to its slot of a stack and circles there', async () => {
    const { key } = s.vehicle
    await s.client.call('params.set', { vehicle: key, name: 'TKOFF_ALT', value: 60 }).catch(() => undefined)
    await until('it is armed', async () => {
      if (s.state['armed'] === true) return true
      await s.client.call('vehicle.setMode', { vehicle: key, mode: 'TAKEOFF' }).catch(() => undefined)
      await s.client.call('vehicle.arm', { vehicle: key, arm: true, force: false }).catch(() => undefined)
      await new Promise((r) => setTimeout(r, 500))
      return false
    })
    await until('it is 40 m up', () => (s.fast?.alt ?? 0) > 40)
    const plane: Plane = { key, name: '1', sysid: 1, amsl: s.fast!.altasl, homeAmsl: s.fast!.altasl - s.fast!.alt }
    const center = { lat: HOME.lat + 0.004, lng: HOME.lng }
    const plan = planStackedOrbit([plane], 3, 120, 30, HOME.alt)
    expect(plan.errors).toEqual([])
    const io: Orbiter = {
      blocked: () => undefined, mode: () => String(s.state['mode'] ?? ''), wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      setMode: async (k, mode) => ((await s.client.call('vehicle.setMode', { vehicle: k, mode })).outcome === 'accepted' ? undefined : 'rejected'),
      guided: (k, to) => s.client.call('vehicle.guided', { vehicle: k, ...to }),
    }
    const status: string[] = []
    await sendStack(io, plan, center, new Set(), (_, text) => { status.push(text) }, () => false)
    expect(status).toEqual(['Sending...', 'Accepted'])
    expect(String(s.state['mode']).toUpperCase()).toBe('GUIDED')
    await until('it circles the point at 120 m', () => s.fast !== undefined && Math.abs(s.fast.alt - 120) < 8 && distanceOf(center, s.fast) < 150)
  })
})
