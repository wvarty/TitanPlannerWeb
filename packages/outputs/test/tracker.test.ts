import { SerialPortMock } from 'serialport'
import { expect, it } from 'vitest'
import { trackerWith } from '../src/tracker.ts'
import type { TrackerState } from '@tgcs/core/api/tracker.ts'
import { host, rest, until } from './host.ts'

const axis = { range: 360, pulses: 1000, center: 1500, trim: 0, reverse: false, speed: 100, acceleration: 5 }
const config = { type: 'ardutracker' as const, pan: axis, tilt: { ...axis, range: 90 } }
function made(state: object, pace = 0.002) {
  const path = `/dev/tracker${Math.random()}`
  SerialPortMock.binding.createPort(path, { record: true })
  let port: SerialPortMock | undefined
  const h = host({ TrackerLocation: { lat: -35.36, lng: 149.15, alt: 580 }, AZToMAV: 90, ELToMAV: 45, DistToHome: 900, localsnrdb: 0, ...state })
  const f = trackerWith({ create: (o) => (port = new SerialPortMock(o)), pace })(h.ctx)
  return { h, f, sent: () => port?.port?.recording.toString() ?? '', start: () => f.handlers['tracker.start']({ path, baud: 57600, config }, rest) }
}
it('centers the antenna, follows the vehicle, takes another trim while it runs, and stops', { timeout: 15_000 }, async () => {
  const { h, f, sent, start } = made({})
  await start()
  await until(() => sent().startsWith('!!!PAN:1500,TLT:1500\n'))
  await until(() => sent().includes('!!!PAN:1750,TLT:2000\n'))
  expect(h.last<TrackerState>('tracker')).toMatchObject({ running: true, tone: 'good', output: { pan: 1750, tilt: 2000 }, vehicle: { azimuth: 90, elevation: 45, distance: 900 } })
  f.handlers['tracker.trim']({ pan: 90, tilt: 45 }, rest)
  await until(() => sent().endsWith('!!!PAN:1500,TLT:1500\n!!!PAN:1500,TLT:1500\n'))
  await expect(start()).rejects.toThrow('connected already')
  await f.handlers['tracker.stop']({}, rest)
  expect(h.last<TrackerState>('tracker')).toMatchObject({ running: false, status: 'Not connected' })
})
it('waits while there is no position, and wants a range', { timeout: 15_000 }, async () => {
  const { h, f, sent, start } = made({ lat: 0, lng: 0 })
  await expect(f.handlers['tracker.start']({ path: 'x', baud: 9600, config: { ...config, pan: { ...axis, range: 0 } } }, rest)).rejects.toThrow('Invalid Pan Range')
  await start()
  await until(() => h.last<TrackerState>('tracker')?.tone === 'caution')
  // a second's worth of turns
  await new Promise((r) => setTimeout(r, 1000))
  expect(sent()).toBe('!!!PAN:1500,TLT:1500\n')
  await f.stop?.()
})
it('finds the trim where the radio hears best, and goes back when it is canceled', { timeout: 20_000 }, async () => {
  const { h, f, start } = made({ localsnrdb: 20 })
  await start()
  // best at 37 degrees: the radio as the antenna is turned
  const progress = ({ pan }: { pan: number }) => { h.v.state = { ...h.v.state, localsnrdb: 40 - Math.abs(next(pan) - 37) / 3 } as never }
  // what is heard at an angle is read before its progress is told; so it is told of the one after
  let step = 30, at = -90
  const next = (pan: number) => {
    if (pan < at) step = step === 30 ? 5 : 1
    at = pan
    return pan + step
  }
  const { pan } = await f.handlers['tracker.find']({}, { signal: rest.signal, progress })
  expect(Math.abs(pan - 37)).toBeLessThanOrEqual(6)
  const stop = new AbortController()
  stop.abort()
  await expect(f.handlers['tracker.find']({}, { signal: stop.signal, progress: () => {} })).rejects.toThrow('Cancelled')
  h.v.state = { ...h.v.state, localsnrdb: 0 } as never
  await expect(f.handlers['tracker.find']({}, rest)).rejects.toThrow('No valid Sik radio')
  await f.stop?.()
})
