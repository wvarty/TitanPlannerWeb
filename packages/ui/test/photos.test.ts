import { expect, test } from 'vitest'
import { shotOf, withShot } from '../src/fly/photos/photos.ts'

test('the autopilot’s report of a photo, and a camera’s own', () => {
  expect(shotOf('CAMERA_FEEDBACK', { time_usec: 12_500_000n, cam_idx: 0, img_idx: 7, lat: -353632610, lng: 1491652300, alt_msl: 684.5, roll: 2, pitch: -1, yaw: 90 }, 1))
    .toEqual({ compid: 1, time: 12.5, camera: 0, image: 7, lat: -35.363261, lng: 149.16523, alt: 684.5, roll: 2, pitch: -1, yaw: 90 })
  const half = Math.SQRT1_2
  const own = shotOf('CAMERA_IMAGE_CAPTURED', { time_boot_ms: 9000, camera_id: 1, lat: 10_000_000, lon: 20_000_000, alt: 120_000, q: [half, 0, 0, half], image_index: 3, capture_result: 1 }, 100)!
  expect(own).toMatchObject({ compid: 100, time: 9, lat: 1, lng: 2, alt: 120, image: 3 })
  expect(own.yaw).toBeCloseTo(90)
  expect(own.roll).toBeCloseTo(0)
  expect(shotOf('CAMERA_IMAGE_CAPTURED', { capture_result: 0 }, 100)).toBeUndefined()
  expect(shotOf('CAMERA_FEEDBACK', { time_usec: 1n, cam_idx: 0, img_idx: 0, lat: 0, lng: 0, alt_msl: 0, roll: 0, pitch: 0, yaw: 0 }, 1)).toBeUndefined()
})
test('a photo told of twice is kept once', () => {
  const a = shotOf('CAMERA_FEEDBACK', { time_usec: 1e6, cam_idx: 0, img_idx: 1, lat: 1e7, lng: 1e7, alt_msl: 1, roll: 0, pitch: 0, yaw: 0 }, 1)!
  expect(withShot([a], { ...a })).toHaveLength(1)
  expect(withShot([a], { ...a, time: 2 })).toEqual([{ ...a, time: 2 }])
  expect(withShot([a], { ...a, time: 2, image: 2 })).toHaveLength(2)
})
