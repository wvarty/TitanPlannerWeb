import { describe, expect, it } from 'vitest'
import { Camera, defaultFov } from '../../src/camera/camera.ts'
import { GimbalManager, ROI_FRAME } from '../../src/camera/gimbal.ts'
import { eulerOf, fromEuler, RAD, rotate } from '../../src/camera/rotation.ts'
import { CAMERA_CAP_FLAGS as CAP, GIMBAL_DEVICE_FLAGS as DEV, GIMBAL_MANAGER_CAP_FLAGS as G } from '../../src/mavlink/generated/enums.ts'
import { encodeV2, FrameParser } from '../../src/mavlink/index.ts'
import type { MavMessageName, MavMessages } from '../../src/mavlink/generated/messages.ts'

const frame = <N extends MavMessageName>(name: N, d: Partial<MavMessages[N]>) => new FrameParser().push(encodeV2(name, d, { sysid: 1, compid: 100, seq: 0 }))[0]!
const north = { lat_camera: 47e7, lon_camera: 8e7, alt_camera: 200_000, lat_image: 47.0009e7, lon_image: 8e7, alt_image: 100_000, q: [1, 0, 0, 0] }

describe('camera', () => {
  it('captures by its flags and its mode', () => {
    const c = new Camera()
    expect(c.canCaptureImage).toBe(false)
    c.handle(frame('CAMERA_INFORMATION', { flags: CAP.CAPTURE_IMAGE | CAP.CAPTURE_VIDEO | CAP.HAS_MODES }))
    expect([c.canCaptureImage, c.canCaptureVideo]).toEqual([true, false])
    c.handle(frame('CAMERA_SETTINGS', { mode_id: 1 }))
    expect([c.canCaptureImage, c.canCaptureVideo]).toEqual([false, true])
    c.handle(frame('CAMERA_INFORMATION', { flags: CAP.CAPTURE_IMAGE | CAP.CAPTURE_VIDEO | CAP.HAS_MODES | CAP.CAN_CAPTURE_IMAGE_IN_VIDEO_MODE }))
    expect(c.canCaptureImage).toBe(true)
  })
  it('numbers its pictures, so that a repeated command takes one', () => {
    const c = new Camera(), [a, b] = [c.takePicture(), c.takePicture()]
    expect(b.params[3]! - a.params[3]!).toBe(1)
  })
  it('finds the ground in the picture', () => {
    const c = new Camera()
    expect(c.imagePoint(0, 0, defaultFov)).toBeUndefined()
    c.handle(frame('CAMERA_FOV_STATUS', { ...north, hfov: NaN, vfov: NaN }))
    expect(c.imagePoint(0, 0, defaultFov)).toMatchObject({ lng: 8, alt: 100 })
    // 100 m ahead and 100 m below: 15 degrees lower is 57.7 m ahead
    const low = c.imagePoint(0, 1, defaultFov)!
    expect((low.lat - 47) * 111_319).toBeCloseTo(57.7, 0)
    // to the right is east of a camera that looks north
    expect(c.imagePoint(1, 0, defaultFov)!.lng).toBeGreaterThan(8)
    expect(c.angles(defaultFov)).toEqual({ hfov: 40, vfov: 30 })
    // it doesn't know where, or it looks over the horizon
    for (const unknown of [{ lat_image: 0x7fffffff }, { lon_image: -0x80000000 }, { lat_camera: 0x7fffffff }]) {
      c.handle(frame('CAMERA_FOV_STATUS', { ...north, ...unknown }))
      expect(c.imagePoint(0, 0, defaultFov)).toBeUndefined()
    }
  })
  it('turns toward a point beside the middle, on either axis', () => {
    const c = new Camera()
    const right = eulerOf(c.pointRotation(1, 0, defaultFov)), up = eulerOf(c.pointRotation(0, -1, defaultFov))
    expect([right.yaw / RAD, right.pitch / RAD].map((v) => Math.round(v) + 0)).toEqual([20, 0])
    expect([up.yaw / RAD, up.pitch / RAD].map((v) => Math.round(v) + 0)).toEqual([0, 15])
    expect(rotate(fromEuler(0, 0, Math.PI / 2), [1, 0, 0])[1]).toBeCloseTo(1)
  })
})
describe('gimbal manager', () => {
  const all = G.HAS_PITCH_AXIS | G.HAS_YAW_AXIS | G.HAS_YAW_FOLLOW | G.HAS_YAW_LOCK | G.CAN_POINT_LOCATION_LOCAL | G.CAN_POINT_LOCATION_GLOBAL
  const gimbal = (cap_flags = all): GimbalManager => { const g = new GimbalManager(); g.handle(frame('GIMBAL_MANAGER_INFORMATION', { gimbal_device_id: 2, cap_flags })); return g }
  it('takes the lowest id for 0', () => {
    const g = gimbal()
    g.handle(frame('GIMBAL_MANAGER_INFORMATION', { gimbal_device_id: 1, cap_flags: 0 }))
    expect([g.can(G.HAS_YAW_AXIS), g.can(G.HAS_YAW_AXIS, 2)]).toEqual([false, true])
  })
  it('sends angles, rates and places, each with NaN for the rest', () => {
    const g = gimbal()
    expect(g.angles(-90, 350, true)).toEqual({ command: 1000, params: [-90, -10, NaN, NaN, 16, 0, 0] })
    expect(g.rates(0, 5, false)).toEqual({ command: 1000, params: [NaN, NaN, 0, 5, 0, 0, 0] })
    expect(g.roi({ lat: 47, lng: 8, alt: 400, frame: ROI_FRAME })).toEqual({ command: 195, frame: 0, params: [0, 0, 0, 0], x: 470000000, y: 80000000, z: 400 })
    expect(gimbal(G.HAS_PITCH_AXIS).rates(0, 5, false)).toEqual({ missing: "The gimbal can't pan" })
  })
  it('knows its attitude over the earth whichever frame it tells it in', () => {
    const g = gimbal(), tell = (flags: number): void => { g.handle(frame('GIMBAL_MANAGER_STATUS', { gimbal_device_id: 2, flags })); g.handle(frame('GIMBAL_DEVICE_ATTITUDE_STATUS', { gimbal_device_id: 2, q: [...fromEuler(0, 0, 30 * RAD)] })) }
    tell(DEV.YAW_IN_VEHICLE_FRAME)
    expect(g.info(90).yaw).toBeCloseTo(120, 3)
    tell(DEV.YAW_IN_EARTH_FRAME)
    expect(g.info(90).yaw).toBeCloseTo(30, 3)
    tell(0)
    expect(g.info(90).yaw).toBeCloseTo(120, 3)
  })
})
