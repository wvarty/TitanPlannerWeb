/** The camera of a simulated vehicle, from the simulator's packets to a player, with a window that draws nothing. */
import { createSocket } from 'node:dgram'
import { afterEach, expect, it, vi } from 'vitest'
import { cameraBitrate, cameraDefaults, cameraUrl, type CameraFeed } from '@tgcs/core/api/services-camera.ts'
import type { VideoPacket } from '@tgcs/core/api/services-video.ts'
import { Camera } from '../src/sitl/camera.ts'
import { flightGearPort, parseFdm } from '../src/sitl/flightgear.ts'
import { playRtsp } from '../src/video/rtsp.ts'

/** far from what simulators on this computer have */
const INSTANCE = 170, PORT = 28_554
const packet = (lat: number, lng: number, alt: number, yaw: number): Buffer => {
  const b = Buffer.alloc(408), rad = Math.PI / 180
  b.writeUInt32BE(24, 0)
  b.writeDoubleBE(lng * rad, 8)
  b.writeDoubleBE(lat * rad, 16)
  b.writeDoubleBE(alt, 24)
  b.writeFloatBE(yaw * rad, 44)
  return b
}
const place = { home: { lat: 34, lng: -118, alt: 240, heading: 90 }, wind: { speed: 3, direction: 270 } }
const START = Buffer.of(0, 0, 0, 1), SPS = Buffer.from('Z0LAHtkAoD2wEQAAAwABAAADADwPFi5I', 'base64'), PPS = Buffer.from('aMuMsg==', 'base64')
const picture = (key: boolean) => ({ key, at: performance.now(), data: Buffer.concat([START, Buffer.of(9, 0x10), ...(key ? [START, SPS, START, PPS, START, Buffer.of(0x65, 0x88, 1, 2)] : [START, Buffer.of(0x41, 0x9a, 1, 2)])]) })
const cameras: Camera[] = []
const make = (changed = () => {}, free = () => Promise.resolve(true)) => {
  const c = new Camera(INSTANCE, { ...cameraDefaults, port: PORT }, place, free, changed)
  cameras.push(c)
  return c
}
afterEach(async () => { await Promise.all(cameras.splice(0).map((c) => c.close())) })

it('reads what the simulator sends FlightGear', () => {
  const p = parseFdm(packet(34.5, -118.25, 250, 90))!
  expect([p.lat, p.lng, p.alt].map((v) => Number(v.toFixed(6)))).toEqual([34.5, -118.25, 250])
  expect(p.yaw).toBeCloseTo(Math.PI / 2, 5)
  expect(parseFdm(Buffer.alloc(408))).toBeUndefined()
  expect(parseFdm(Buffer.alloc(20))).toBeUndefined()
  expect(flightGearPort(2)).toBe(5523)
})
it('tells the window that draws it where the vehicle is, and streams its pictures', async () => {
  const camera = make(), feed: CameraFeed[] = [], window = new AbortController(), udp = createSocket('udp4')
  await expect(camera.feed(window.signal, () => {})).resolves.toBeUndefined() // off: there is nothing to draw
  await camera.set({ on: true })
  expect(camera.status).toMatchObject({ on: true, live: false, watching: 0, port: PORT, error: '' })
  const fed = camera.feed(window.signal, (f) => feed.push(f))
  expect(feed[0]).toEqual({ t: 'set', mode: 'Digital 720p', fps: 30, noise: 0, watching: 0, home: { lat: 34, lng: -118, heading: 90 }, wind: { speed: 3, direction: 270 } })
  for (let i = 0; i < 40; i++) udp.send(packet(34, -118, 240 + i, 0), flightGearPort(INSTANCE), '127.0.0.1')
  await vi.waitFor(() => expect(feed.flatMap((f) => (f.t === 'poses' ? f.poses : [])).at(-1)).toMatchObject({ step: 40, height: expect.closeTo(39, 6) }))
  udp.close()

  camera.picture(picture(true))
  expect(camera.status.live).toBe(true)
  const got: VideoPacket[] = [], end = new AbortController()
  const sending = setInterval(() => camera.picture(picture(feed.at(-1)?.t === 'key')), 20)
  await playRtsp(cameraUrl(PORT), (p) => { got.push(p); if (got.length > 3) end.abort() }, end.signal)
  clearInterval(sending)
  expect(got.slice(0, 2)).toMatchObject([{ t: 'config' }, { t: 'unit', key: true }])
  // it was told of the player
  expect(feed.some((f) => f.t === 'set' && f.watching === 1)).toBe(true)

  await camera.set({ mode: 'Analog 480p', noise: 40, fps: 60 })
  expect(feed.findLast((f) => f.t === 'set')).toMatchObject({ mode: 'Analog 480p', noise: 40, fps: 60 })
  await expect(camera.set({ port: PORT + 1 })).rejects.toThrow('while the camera is off')
  // the window has gone: no picture until another draws it
  window.abort()
  await fed
  expect(camera.status).toMatchObject({ on: true, live: false })
  await camera.set({ on: false })
  expect(camera.status.on).toBe(false)
  await camera.set({ on: true, port: PORT + 1 })
  expect(camera.status).toMatchObject({ on: true, port: PORT + 1, mode: 'Analog 480p' })
})
it('takes the first free port from its own, but no other than one that was typed, and says what a window could not draw', async () => {
  const taken = new Set([PORT, PORT + 1]), camera = make(undefined, ((port: number) => Promise.resolve(!taken.has(port))) as () => Promise<boolean>)
  await camera.set({ on: true })
  expect(camera.status).toMatchObject({ on: true, port: PORT + 2, error: '' })
  await camera.set({ on: false })
  await expect(camera.set({ on: true, port: PORT })).rejects.toThrow(`Port ${PORT} is in use`)
  expect(camera.status).toMatchObject({ on: false, error: `Port ${PORT} is in use` })
  await camera.set({ on: true, port: PORT + 3 })
  await camera.failed('No graphics')
  expect(camera.status).toMatchObject({ on: false, error: 'No graphics' })
})
it('has more bits for more pictures, by the root', () => {
  expect([cameraBitrate('Digital 720p', 30), cameraBitrate('Analog 480p', 60)]).toEqual([6_000_000, 7_071_067])
})
