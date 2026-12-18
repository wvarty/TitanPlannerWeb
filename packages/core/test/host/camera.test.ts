import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CameraView } from '../../src/api/camera.ts'
import { camera } from '../../src/host/camera.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { CAMERA_CAP_FLAGS as CAP, GIMBAL_MANAGER_CAP_FLAGS as G, MAV_CMD } from '../../src/mavlink/generated/enums.ts'
import { MSG_ID } from '../../src/mavlink/generated/messages.ts'
import { openLink } from '../link/fake.ts'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { stop?.(); vi.useRealTimers() })
let stop: (() => unknown) | undefined
const fov = { hfov: 40, vfov: 30, useReported: true }

function start(readOnly = false) {
  const l = openLink({ readOnly }), views: CameraView[] = []
  l.heartbeat()
  l.heartbeat(30, { compid: 100 }); l.heartbeat(2, { sysid: 2 })
  const f = camera({
    links: () => [l.link], selected: () => [l.link, l.vehicle()], onLink: (cb: (x: unknown) => unknown) => void cb(l.link),
    emit: (_: string, v: CameraView) => void views.push(v), config: l.link.config,
  } as unknown as HostContext) as unknown as { handlers: Record<string, (a: unknown, c?: unknown) => unknown>; stop(): void }
  stop = () => { f.stop() }
  const call = <T = unknown>(name: string, a: object = {}, c: object = { signal: new AbortController().signal, progress: () => {} }): T => f.handlers[`camera.${name}`]!(a, c) as T
  const asked = (command: number): Record<string, number>[] => [...l.t.of('COMMAND_LONG'), ...l.t.of('COMMAND_INT')].filter((c) => c.command === command) as never
  const ack = (command: number, compid = 1, result = 0): void => { l.say('COMMAND_ACK', { command, result, target_system: 255, target_component: 190 }, { compid }) }
  const known = (): void => {
    l.say('CAMERA_INFORMATION', { vendor_name: [...'Acme'].map((c) => c.charCodeAt(0)) as never, flags: CAP.CAPTURE_IMAGE | CAP.CAPTURE_VIDEO | CAP.HAS_TRACKING_POINT | CAP.HAS_BASIC_ZOOM, cam_definition_version: 3, cam_definition_uri: 'http://cam/def.xml' }, { compid: 100 })
    l.say('GIMBAL_MANAGER_INFORMATION', { gimbal_device_id: 1, cap_flags: G.HAS_RETRACT | G.HAS_NEUTRAL | G.HAS_PITCH_AXIS | G.HAS_YAW_AXIS | G.HAS_YAW_FOLLOW | G.HAS_YAW_LOCK | G.CAN_POINT_LOCATION_LOCAL | G.CAN_POINT_LOCATION_GLOBAL })
  }
  return { ...l, call, views, asked, ack, known }
}

describe('cameras and gimbals', () => {
  it('asks 2 s after a camera came, and again every 38 s, by itself and not for a window', () => {
    const s = start()
    expect(s.asked(MAV_CMD.REQUEST_MESSAGE)).toHaveLength(0)
    vi.advanceTimersByTime(2100)
    const asks = s.asked(MAV_CMD.REQUEST_MESSAGE)
    expect(asks.filter((a) => a['param1'] === MSG_ID.CAMERA_INFORMATION).map((a) => `${a['target_system']}/${a['target_component']}`)).toEqual(['1/1', '1/100', '2/1'])
    expect(asks.some((a) => a['param1'] === MSG_ID.GIMBAL_MANAGER_INFORMATION && a['target_system'] === 0)).toBe(true)
    vi.advanceTimersByTime(38_000)
    expect(s.asked(MAV_CMD.REQUEST_MESSAGE).length).toBeGreaterThan(asks.length)
  })
  it('sends nothing on a read only link', () => {
    const s = start(true)
    vi.advanceTimersByTime(90_000)
    expect(s.asked(MAV_CMD.REQUEST_MESSAGE)).toHaveLength(0)
    expect(s.call<CameraView>('view').readOnly).toBe(true)
  })
  it('finds a camera with an id of its own, and keeps the gimbals of systems apart', () => {
    const s = start()
    s.known()
    s.say('GIMBAL_MANAGER_INFORMATION', { gimbal_device_id: 1, cap_flags: 0 }, { sysid: 2 })
    vi.advanceTimersByTime(300)
    const v = s.views.at(-1)!
    expect(v.cameras.map((c) => c.vendor)).toEqual(['Acme'])
    expect(v.active).toBe(v.cameras[0]!.key)
    expect(v.gimbal).toMatchObject({ found: true, canRetract: true, canLock: true })
  })
  it('takes a picture with the camera and reports its answer', async () => {
    const s = start()
    s.known()
    const answer = s.call<Promise<unknown>>('act', { action: 'takePicture' })
    await vi.advanceTimersByTimeAsync(10)
    expect(s.asked(MAV_CMD.IMAGE_START_CAPTURE)[0]).toMatchObject({ target_component: 100, param3: 1 })
    s.ack(MAV_CMD.IMAGE_START_CAPTURE, 100, 4)
    expect(await answer).toMatchObject({ outcome: 'rejected', text: 'FAILED' })
  })
  it('points the gimbal, and says what it lacks', async () => {
    const s = start()
    expect(() => s.call('act', { action: 'retract' })).toThrow('no gimbal')
    s.known()
    const down = s.call<Promise<unknown>>('act', { action: 'pointDown' })
    await vi.advanceTimersByTimeAsync(10)
    expect(s.asked(MAV_CMD.DO_GIMBAL_MANAGER_PITCHYAW)[0]).toMatchObject({ target_component: 1, param1: -90, param2: 0, param5: 0 })
    s.ack(MAV_CMD.DO_GIMBAL_MANAGER_PITCHYAW)
    expect(await down).toMatchObject({ outcome: 'accepted' })
    await expect(s.call<Promise<unknown>>('act', { action: 'pointHome' })).rejects.toThrow('home')
    s.say('GIMBAL_MANAGER_INFORMATION', { gimbal_device_id: 1, cap_flags: 0 })
    expect(() => s.call('act', { action: 'retract' })).toThrow("can't retract")
  })
  it('starts a movement without waiting, and repeats the stop until it is answered', async () => {
    const s = start()
    s.known()
    expect(await s.call('rates', { pitch: 5, yaw: 0, lock: true })).toMatchObject({ outcome: 'sent' })
    const stopped = s.call<Promise<unknown>>('rates', { pitch: 0, yaw: 0, lock: true })
    await vi.advanceTimersByTimeAsync(2100)
    expect(s.asked(MAV_CMD.DO_GIMBAL_MANAGER_PITCHYAW).map((c) => c['param3'])).toEqual([5, 0, 0])
    s.ack(MAV_CMD.DO_GIMBAL_MANAGER_PITCHYAW)
    expect(await stopped).toMatchObject({ outcome: 'accepted' })
  })
  it('tracks a point, and refuses a rectangle the camera can’t track', async () => {
    const s = start()
    s.known()
    const point = s.call<Promise<unknown>>('track', { x1: 0, y1: 0.5 })
    await vi.advanceTimersByTimeAsync(10)
    expect(s.asked(MAV_CMD.CAMERA_TRACK_POINT)[0]).toMatchObject({ param1: 0.5, param2: 0.75 })
    s.ack(MAV_CMD.CAMERA_TRACK_POINT, 100)
    await point
    expect(s.asked(MAV_CMD.SET_MESSAGE_INTERVAL).some((c) => c['param1'] === MSG_ID.CAMERA_TRACKING_IMAGE_STATUS && c['param2'] === 200_000)).toBe(true)
    await expect(s.call<Promise<unknown>>('track', { x1: 0, y1: 0, x2: 1, y2: 1 })).rejects.toThrow('rectangle')
    expect(s.call('imagePoint', { x: 0, y: 0, fov })).toBeNull()
  })
  it('Ctrl+Z asks component 100 for everything and starts its stream', async () => {
    const s = start(), all = [521, 2504, 522, 530, 525, 2502]
    const wake = s.call<Promise<unknown>>('wake')
    for (const c of all) { await vi.advanceTimersByTimeAsync(10); s.ack(c, 100) }
    expect(await wake).toMatchObject({ outcome: 'accepted' })
    expect(s.t.of('COMMAND_LONG').filter((c) => c.target_component === 100).map((c) => c.command)).toEqual(all)
  })
  it('reads and writes the camera’s own settings with the raw bytes', async () => {
    const s = start(), shown: { rows: { name: string; value: string | null; pending: boolean }[] }[] = [], key = [...s.link.vehicles.values()].find((v) => v.compid === 100)!.key
    s.known()
    const about = s.call<Promise<unknown>>('about', { camera: key })
    s.known()
    expect(await about).toMatchObject({ uri: 'http://cam/def.xml', version: 3 })
    const end = new AbortController(), definition = new TextEncoder().encode('<mavlinkcamera><definition version="1"><model>X</model></definition><parameters><parameter name="ISO" type="uint32"><options><option name="Low" value="100"/><option name="High" value="200"/></options></parameter></parameters></mavlinkcamera>')
    const open = s.call<Promise<void>>('settings', { camera: key, definition }, { signal: end.signal, progress: (v: never) => void shown.push(v) })
    expect(s.t.of('PARAM_EXT_REQUEST_LIST').length + s.t.of('PARAM_EXT_REQUEST_READ').length).toBeGreaterThan(0)
    s.say('PARAM_EXT_VALUE', { param_id: 'ISO', param_value: Uint8Array.of(200) as never, param_type: 5, param_count: 1, param_index: 0 }, { compid: 100 })
    expect(shown.at(-1)!.rows[0]).toMatchObject({ name: 'ISO', value: '200' })
    s.call('setting', { camera: key, name: 'ISO', value: '200' })
    expect(shown.at(-1)!.rows[0]!.pending).toBe(true)
    expect(s.t.of('PARAM_EXT_SET')[0]).toMatchObject({ param_id: 'ISO', target_component: 100 })
    end.abort()
    await open
    expect(() => s.call('setting', { camera: key, name: 'ISO', value: '100' })).toThrow('open')
  })
})
