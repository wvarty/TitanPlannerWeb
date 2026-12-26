/** The transmitter of a simulated vehicle, between a simulator that is only a TCP port and a planner that is only a UDP one. */
import { createSocket, type Socket as UdpSocket } from 'node:dgram'
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { encodeV2, FrameParser, type MavFrame } from '@tgcs/core/mavlink/index.ts'
import { SimulatedRadio } from '../src/sitl/radio.ts'

const home = { lat: 34, lng: -118 }
let server: Server, planner: UdpSocket, radio: SimulatedRadio
const here: Socket[] = []
const start = async () => {
  server = createServer((s) => void here.push(s.on('error', () => {})))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  radio = await SimulatedRadio.open((server.address() as AddressInfo).port, home, { power: 100 })
  planner = createSocket('udp4')
  const parser = new FrameParser(), got: MavFrame[] = []
  planner.on('message', (b) => got.push(...parser.push(b)))
  return { got, say: () => planner.send(encodeV2('HEARTBEAT', { type: 6, autopilot: 8 }), radio.port, '127.0.0.1') }
}
afterEach(async () => {
  await radio.close()
  planner.close()
  for (const s of here.splice(0)) s.destroy()
  await new Promise((r) => server.close(r))
})
const beat = encodeV2('HEARTBEAT', { type: 2, autopilot: 3 }, { sysid: 1, compid: 1 })
const at = (km: number) => encodeV2('GLOBAL_POSITION_INT', { lat: (home.lat + km / 111.32) * 1e7, lon: home.lng * 1e7, relative_alt: 100_000 }, { sysid: 1, compid: 1 })
const last = (got: MavFrame[]) => got.findLast((f) => f.is('MLRS_RADIO_LINK_STATS'))?.as('MLRS_RADIO_LINK_STATS')

it('passes MAVLink on both ways, and reports a link that gets weaker with the distance', async () => {
  const { got, say } = await start()
  // nobody is let in before a planner speaks
  await new Promise((r) => setTimeout(r, 100))
  expect(here).toHaveLength(0)
  say()
  await expect.poll(() => here.length).toBe(1)
  const heard: Buffer[] = []
  here[0]!.on('data', (b) => heard.push(b))
  say()
  await expect.poll(() => Buffer.concat(heard).length).toBeGreaterThan(0)
  // in pieces, as TCP may
  const both = Buffer.concat([beat, at(0.5)])
  here[0]!.write(both.subarray(0, 30))
  await new Promise((r) => setTimeout(r, 30))
  here[0]!.write(both.subarray(30))
  await expect.poll(() => last(got)?.rx_rssi1, { timeout: 3000 }).toBeGreaterThan(0)
  expect(got.filter((f) => f.compid === 1).map((f) => f.def!.name)).toEqual(['HEARTBEAT', 'GLOBAL_POSITION_INT'])
  const stats = got.find((f) => f.is('MLRS_RADIO_LINK_STATS'))!, near = last(got)!.rx_rssi1
  expect([stats.sysid, stats.compid]).toEqual([1, 241])
  expect(got.find((f) => f.is('MLRS_RADIO_LINK_INFORMATION'))!.as('MLRS_RADIO_LINK_INFORMATION')).toMatchObject({ mode_str: '200HzF', tx_power: 20 })
  here[0]!.write(at(20))
  // 32 dB of distance and more, less what fading may take
  await expect.poll(() => last(got)!.rx_rssi1, { timeout: 3000 }).toBeGreaterThan(near + 25)
})
it('stays when the vehicle reboots, and finds it again', async () => {
  const { got, say } = await start()
  say()
  await expect.poll(() => here.length).toBe(1)
  here[0]!.destroy()
  await expect.poll(() => here.length, { timeout: 3000 }).toBe(2)
  here[1]!.write(beat)
  await expect.poll(() => got.length).toBeGreaterThan(0)
})
