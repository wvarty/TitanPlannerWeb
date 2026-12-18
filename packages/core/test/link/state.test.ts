import { describe, expect, it } from 'vitest'
import { openLink } from './fake.ts'

const text = (s: string) => ({ severity: 6, text: s, id: 0, chunk_seq: 0 })
describe('what the link gives a vehicle’s state', () => {
  it('gives a SiK radio’s status, sent as system 51, to the aircraft', () => {
    const { say, heartbeat, vehicle } = openLink()
    heartbeat()
    say('RADIO_STATUS', { rssi: 200, remrssi: 180, txbuf: 90, noise: 40, remnoise: 30, rxerrors: 2, fixed: 1 }, { sysid: 51, compid: 68 })
    expect(vehicle().state.rssi).toBe(200)
    expect(vehicle().state.remrssi).toBe(180)
  })
  it('keeps two vehicles on one link apart', () => {
    const { link, say, heartbeat } = openLink()
    heartbeat()
    heartbeat(1, { sysid: 2 })
    say('ATTITUDE', { roll: 0.5 }, { sysid: 2 })
    expect(link.vehicle(1, 1).state.roll).toBe(0)
    expect(link.vehicle(2, 1).state.roll).toBeCloseTo(28.6, 1)
  })
  it('warns with PreArm texts however minor they are, and lists each text once', () => {
    const { say, heartbeat, vehicle } = openLink()
    heartbeat()
    say('STATUSTEXT', text('PreArm: Compass not calibrated'))
    say('STATUSTEXT', text('EKF3 IMU0 is using GPS'))
    const s = vehicle().state
    expect([s.messageHigh, s.messageHighSeverity]).toEqual(['PreArm: Compass not calibrated', 0])
    expect(vehicle().messages.map((m) => m.text)).toEqual(['PreArm: Compass not calibrated', 'EKF3 IMU0 is using GPS'])
    expect(s.messages).toHaveLength(2)
  })
  it('shows a gimbal’s text on the selected vehicle, with its component', () => {
    const { say, heartbeat, vehicle, link } = openLink()
    heartbeat()
    heartbeat(26, { compid: 154 })
    say('STATUSTEXT', text('Gimbal ready'), { compid: 154 })
    expect(vehicle().messages.map((m) => m.text)).toEqual(['154 : Gimbal ready'])
    expect(link.vehicle(1, 154).messages.map((m) => m.text)).toEqual(['Gimbal ready'])
  })
  it('follows the severity setting', () => {
    const { link, say, heartbeat, vehicle } = openLink()
    heartbeat()
    link.config.severity = 6
    say('STATUSTEXT', text('hello'))
    expect(vehicle().state.messageHigh).toBe('hello')
  })
  it('ends a flight cut off by the link closing', async () => {
    const { t, link, heartbeat, vehicle } = openLink()
    const ended: string[] = []
    vehicle().state.onFlightEnded(({ reason }) => { ended.push(reason) })
    heartbeat()
    t.feed(new Uint8Array())
    heartbeat(2, {})
    vehicle().state.startFlight(false)
    await link.close('unplugged')
    expect(ended).toEqual(['disconnected'])
  })
})
