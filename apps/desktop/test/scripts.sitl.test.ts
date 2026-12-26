/** TP's own sample scripts (testdata/scripts, as they are in TP's Scripts folder) against real ArduPilot, through the real link host. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { nodeFeatures } from '@tgcs/outputs'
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
const samples = join(import.meta.dirname, '../../../testdata/scripts')
const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `scripts: SKIPPED, ${missing}` : 'scripts', () => {
  let sitl: Sitl, host: LinkHost, logs: string, vehicle: VehicleInfo
  const channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  const said: unknown[] = []
  const until = async (what: string, ok: () => Promise<boolean>, ms = 60_000) => {
    for (const end = Date.now() + ms; !(await ok());) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}: ${JSON.stringify(await client.call('scripts.state', {}))}`)
      await new Promise((r) => setTimeout(r, 50))
    }
  }
  const state = () => client.call('scripts.state', {})
  const start = (path: string) => client.call('scripts.run', { path, vehicle: vehicle.key, units: { altunits: 'Feet' } })
  const ended = async (ms?: number) => {
    await until('the script ends', async () => (await state()).run?.outcome !== 'running', ms)
    const { run, output } = await state()
    expect(run?.error).toBeUndefined()
    return output
  }
  const own = async (text: string) => {
    writeFileSync(join(logs, 'own.py'), text)
    await start(join(logs, 'own.py'))
    return ended()
  }

  beforeAll(async () => {
    logs = mkdtempSync(join(tmpdir(), 'tgcs-scripts-'))
    sitl = await startSitl({ vehicle: 'copter', speedup: 5 })
    host = new LinkHost(nodePlatform(), nodeFeatures)
    host.attach(portOf(channel.port1))
    client.on('scriptAsks', (a) => { said.push(a) })
    await client.call('host.configure', { logDir: logs })
    vehicle = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port } })
    await until('the vehicle is ready', async () => Number((await client.call('vehicle.state', { vehicle: vehicle.key }))['gpsstatus']) >= 3)
  })
  afterAll(async () => {
    await host.stop()
    await sitl.stop()
    channel.port1.close()
    channel.port2.close()
    rmSync(logs, { recursive: true, force: true })
  })

  it('cs in the chosen units, parameters, modes, messages', async () => {
    const before = (await client.call('params.read', { vehicle: vehicle.key, name: 'RC5_TRIM' })).value
    const out = await own(`
print('asl', round(cs.altasl), 'sats', cs.satcount >= 6, 'lat', round(cs.lat, 2))
print('param', Script.GetParam('RC5_TRIM'), Script.ChangeParam('RC5_TRIM', 1444), Script.GetParam('RC5_TRIM'), Script.GetParam('NOPE'))
print(Script.ChangeParam('NOPE', 1))
print('mode', Script.ChangeMode('loiter'))
while cs.mode.lower() != 'loiter': Script.Sleep(20)
print('roll', cs.roll.ToString('0.0').count('.'))
cs.messages.Clear()
print('none', Script.WaitFor('SomethingNobodySays', 100), len(cs.messages))
h = MAV.getHomePosition()
print('home', round(h.lat, 2))
`)
    const state = await client.call('vehicle.state', { vehicle: vehicle.key })
    expect(out).toContain(`asl ${Math.round(Number(state['altasl']) * 3.2808399)} sats True lat -35.36`)
    expect(out).toContain(`param ${before.toFixed(1)} True 1444.0 0.0\nFalse\nmode True\nroll 1\nnone False`)
    expect(out).toContain('home -35.36')
    expect((await client.call('params.read', { vehicle: vehicle.key, name: 'RC5_TRIM' })).value).toBe(1444)
  })
  it('example4 wp.py writes its mission', async () => {
    await start(join(samples, 'example4 wp.py'))
    expect(await ended()).toMatch(/done\s*$/)
    const items = await client.call('mission.read', { vehicle: vehicle.key, type: 0 })
    expect(items.slice(1).map((i) => [i.command, +i.lat.toFixed(3), +i.lng.toFixed(3), i.alt])).toEqual([[22, 0, 0, 50], [16, -35, 117.8, 50], [16, -35, 117.89, 50], [16, -35, 117.85, 20]])
  })
  it('arms, takes off and flies to a place', async () => {
    const out = await own(`
import MAVLink, MissionPlanner
from MissionPlanner.Utilities import Locationwp
Script.ChangeMode('Guided')
for i in range(60):
    if MAV.doARM(True): break
    Script.Sleep(500)
print('takeoff', MAV.doCommand(MAVLink.MAV_CMD.TAKEOFF, 0, 0, 0, 0, 0, 0, 10))
while cs.alt < 25: Script.Sleep(50)   # feet
to = Locationwp()
Locationwp.lat.SetValue(to, cs.lat + 0.0003); Locationwp.lng.SetValue(to, cs.lng); Locationwp.alt.SetValue(to, 12)
was = cs.lat
MAV.setGuidedModeWP(to)
while cs.lat < was + 0.0002: Script.Sleep(50)
print('there', cs.armed)
print('kill', MAV.doARM(False, True))
`)
    expect(out).toContain('takeoff True\nthere True\nkill True')
  }, 120_000)
  it('example2.py and example10.py: subscriptions, handlers and commands', async () => {
    // STATUSTEXT_LONG is in neither TP's Mavlink.cs nor ours: the sample stops there in TP too
    writeFileSync(join(logs, 'ten.py'), readFileSync(join(samples, 'example10.py'), 'utf8').replace(/sub3 =[^\n]*\n[^\n]*\n/, ''))
    await start(join(logs, 'ten.py'))
    await until('a heartbeat reaches its handler', async () => (await state()).output.includes('got HB'))
    expect(await client.call('scripts.abort', {})).toBe(true)
    expect((await state()).run?.outcome).toBe('aborted')
    // its parameter names are stand-ins, on which TP stops with a timeout as well
    writeFileSync(join(logs, 'two.py'), readFileSync(join(samples, 'example2.py'), 'utf8').replace('PARAMNAME', 'RC5_TRIM'))
    await start(join(logs, 'two.py'))
    await until('it ends', async () => (await state()).run?.outcome !== 'running')
    const { run, output } = await state()
    expect({ error: run?.error, output: output.slice(0, 400) }).toMatchObject({ error: undefined })
  })
  // It takes the root of cs.alt, which is a few centimeters below zero now and then on the ground: Python 3, and so the IronPython 3.4
  // of TP, makes a complex number of that, and math.fabs stops the script. It is meant for a vehicle that flies.
  it('runs example3.py in the air', async () => {
    const up = await own(`
import MAVLink
seen = []
MAV.SubscribeToPacketType(MAVLink.MAVLINK_MSG_ID.GLOBAL_POSITION_INT, lambda m: seen.append(m.data.relative_alt / 1000.0 * 3.2808399) or True)
while len(seen) < 5: Script.Sleep(100)
print('alt is the vehicle\\'s own', abs(cs.alt - seen[-1]) < 1)
Script.ChangeMode('Guided')
for i in range(60):
    if MAV.doARM(True): break
    Script.Sleep(500)
print('takeoff', MAV.doCommand(MAVLink.MAV_CMD.TAKEOFF, 0, 0, 0, 0, 0, 0, 10))
while cs.alt < 25: Script.Sleep(50)
print('up')
`)
    expect(up).toContain("alt is the vehicle's own True\ntakeoff True\nup")
    await start(join(samples, 'example3.py'))
    await until('it has measured the way a few times', async () => ((await state()).output.split('Going to DZ')[1] ?? '').trim().split('\n').length > 5)
    const { run, output } = await state()
    expect(run?.error).toBeUndefined()
    expect(Number(output.trim().split('\n').at(-2))).toBeGreaterThan(1000)
    await client.call('scripts.abort', {})
    expect(await own('print(MAV.doARM(False, True))')).toBe('True\n')
  }, 120_000)
  it.each(['example1.py', 'example5 inject data.py', 'example8 - speech.py', 'rc.py', 'rc - heli.py', 'cubeorange.py', 'TAKEOFF.py', 'PARACHUTE LANDING APPROACH.py', 'wipe.py'])('runs %s', async (name) => {
    await start(join(samples, name))
    const end = Date.now() + 15_000
    while ((await state()).run?.outcome === 'running' && Date.now() < end) await new Promise((r) => setTimeout(r, 100))
    if ((await state()).run?.outcome === 'running') await client.call('scripts.abort', {})
    const { run, output } = await state()
    console.log(name, run?.outcome, JSON.stringify(output.slice(0, 300)))
    expect(run?.error).toBeUndefined()
  }, 40_000)
})
