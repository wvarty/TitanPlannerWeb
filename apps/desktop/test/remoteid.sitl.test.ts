/** Remote ID with ArduPilot's own OpenDroneID: it tells its transmitter who flies and from where, and does not arm until it knows. */
import { createServer, type Socket } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import { FrameParser } from '@tgcs/core/mavlink/index.ts'
import { sentence } from '@tgcs/core/outputs/nmea.ts'
import { sitlMissing } from '../../../packages/transports/test/sitl.ts'
import { Bench, sleep } from './bench.ts'

const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `Remote ID: SKIPPED, ${missing}` : 'Remote ID', () => {
  const b = new Bench()
  /** what the vehicle told its transmitter, the newest of each */
  const heard = new Map<string, Record<string, unknown>>(), sockets: Socket[] = []
  let seq = 0, ready = true
  // the transmitter, on the vehicle's SERIAL1
  const server = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    const parser = new FrameParser()
    s.on('data', (d) => { for (const f of parser.push(d)) if (f.def?.name.startsWith('OPEN_DRONE_ID')) heard.set(f.def.name, f.data as unknown as Record<string, unknown>) })
    const t = setInterval(() => {
      const of = { sysid: 1, compid: 236 }
      s.write(encodeV2('HEARTBEAT', { type: 34, autopilot: 8, system_status: 4, mavlink_version: 3 }, { ...of, seq: seq++ & 255 }))
      s.write(encodeV2('OPEN_DRONE_ID_ARM_STATUS', { status: ready ? 0 : 1, error: ready ? '' : 'missing location' }, { ...of, seq: seq++ & 255 }))
    }, 500)
    s.on('close', () => clearInterval(t))
  })
  const gps = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    const t = setInterval(() => s.write(sentence('$GPGGA,033011.40,3521.6000,S,14909.9000,E,1,10,0.8,584.0,M,19.5,M,,')), 200)
    s.on('close', () => clearInterval(t))
  })
  const portOf = (s: typeof gps) => (s.address() as { port: number }).port
  const state = (): Promise<RemoteIdState> => b.client.call('remoteid.state', {})
  beforeAll(async () => {
    for (const s of [server, gps]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    await b.start({
      // arming asks for what Remote ID asks for
      vehicle: 'copter', speedup: 1, params: { DID_ENABLE: 1, DID_MAVPORT: 1, DID_OPTIONS: 1, SERIAL1_PROTOCOL: 2 },
      args: ['--serial1', `tcpclient:127.0.0.1:${portOf(server)}`],
    })
  }, 120_000)
  afterAll(async () => {
    await b.stop()
    sockets.forEach((s) => s.destroy())
    server.close()
    gps.close()
  })

  it('passes the operator on to the transmitter, and the vehicle arms with it and not without', async () => {
    const arm = () => b.client.call('vehicle.arm', { vehicle: b.key, arm: true })
    const said = async (text: RegExp) => (await b.messages()).some((m) => text.test(m))
    await b.until('the transmitter is heard', async () => (await state()).found)
    await b.until('it knows where it is', () => Number(b.state.gpsstatus) >= 3)
    expect(b.params.get('DID_OPTIONS')?.value).toBe(1)
    await b.until('it refuses for the want of an identity', async () => {
      expect((await arm()).outcome).toBe('rejected')
      return said(/OpenDroneID: UA_TYPE required in BasicID/)
    }, 60_000)

    await b.client.call('remoteid.identity', { uasId: 'TGCSTEST0001', uasIdType: 1, uaType: 2, operatorId: 'GBR1a2b3c4d5e6f7-xyz', operatorIdType: 0, selfIdType: 0, selfId: 'Survey' })
    await b.client.call('remoteid.gps', { from: { kind: 'tcp', host: '127.0.0.1', port: portOf(gps) } })
    const text = (v: unknown) => (typeof v === 'string' ? v : String.fromCharCode(...(v as number[]))).replace(/\0.*$/s, '')
    await b.until('the transmitter has all of it, from the vehicle', () => {
      const id = heard.get('OPEN_DRONE_ID_BASIC_ID'), op = heard.get('OPEN_DRONE_ID_OPERATOR_ID'), sys = heard.get('OPEN_DRONE_ID_SYSTEM'), self = heard.get('OPEN_DRONE_ID_SELF_ID')
      return text(id?.['uas_id'] ?? '') === 'TGCSTEST0001' && text(op?.['operator_id'] ?? '') === 'GBR1a2b3c4d5e6f7' && sys?.['operator_latitude'] === -353600000 && text(self?.['description'] ?? '') === 'Survey'
    }, 40_000)
    expect(heard.get('OPEN_DRONE_ID_LOCATION')).toBeDefined()
    expect(await state()).toMatchObject({ arm: { text: 'Ready' }, status: { text: 'Remote ID OK', tone: 'good' } })

    ready = false
    await b.until('the transmitter is not ready', async () => (await state()).arm.text === 'missing location')
    await sleep(600)
    expect((await arm()).outcome).toBe('rejected')
    await b.until('for that', () => said(/OpenDroneID: missing location/), 10_000)
    ready = true
    await b.client.call('remoteid.emergency', { on: true })
    await b.until('the emergency is passed on', () => heard.get('OPEN_DRONE_ID_SELF_ID')?.['description_type'] === 1, 20_000)
    await b.client.call('remoteid.emergency', { on: false })
    await b.until('it arms', async () => (await arm()).outcome === 'accepted', 30_000)
  }, 180_000)
})
