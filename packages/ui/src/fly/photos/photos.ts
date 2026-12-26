/** The photos the vehicles say they took, kept while the app runs. TP MAVLinkInterface.cs 5969, CurrentState camerapoints. */
import { create } from 'zustand'
import type { VehicleKey, WatchedMessage } from '@tgcs/core/api/link.ts'
import type { PhotoShot } from '@tgcs/core/grid/photos.ts'
import { link, useVehicles } from '../../stores/index.ts'

const MOST = 20_000
/** By link and system: an aircraft's camera and its autopilot both tell of photos */
export const usePhotos = create<{ shots: Readonly<Record<string, readonly PhotoShot[]>>; overlap: boolean }>(() => ({ shots: {}, overlap: false }))
export const systemOf = (v: { linkId: string; sysid: number }): string => `${v.linkId}/${v.sysid}`
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : NaN)

/** MAVLink common.xml: CAMERA_FEEDBACK (ardupilotmega), CAMERA_IMAGE_CAPTURED. Undefined for a photo that wasn't taken or has no place. */
export function shotOf(name: string, d: Readonly<Record<string, unknown>>, compid: number): PhotoShot | undefined {
  let shot: PhotoShot
  if (name === 'CAMERA_FEEDBACK') {
    shot = {
      compid, time: num(d['time_usec']) / 1e6, camera: num(d['cam_idx']), image: num(d['img_idx']), lat: num(d['lat']) / 1e7, lng: num(d['lng']) / 1e7, alt: num(d['alt_msl']),
      roll: num(d['roll']), pitch: num(d['pitch']), yaw: num(d['yaw']),
    }
  } else if (name === 'CAMERA_IMAGE_CAPTURED') {
    if (num(d['capture_result']) === 0) return undefined
    const [w = 1, x = 0, y = 0, z = 0] = Array.isArray(d['q']) ? d['q'].map(num) : []
    const deg = 180 / Math.PI
    shot = {
      compid, time: num(d['time_boot_ms']) / 1000, camera: num(d['camera_id']), image: num(d['image_index']), lat: num(d['lat']) / 1e7, lng: num(d['lon']) / 1e7, alt: num(d['alt']) / 1000,
      roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * deg, pitch: Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))) * deg, yaw: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * deg,
    }
  } else return undefined
  return (shot.lat === 0 && shot.lng === 0) || !Number.isFinite(shot.lat + shot.lng + shot.alt + shot.roll + shot.pitch + shot.yaw) ? undefined : shot
}
/** The same photo told again takes the place of the first. */
export function withShot(list: readonly PhotoShot[], shot: PhotoShot): readonly PhotoShot[] {
  if (list.some((s) => s.compid === shot.compid && s.time === shot.time)) return list
  return [...list.filter((s) => s.compid !== shot.compid || s.camera !== shot.camera || s.image !== shot.image), shot].slice(-MOST)
}

let started = false
/** Asks for the messages of every vehicle from now on. Once for the app. */
export function recordPhotos(): void {
  if (started) return
  started = true
  const names = ['CAMERA_FEEDBACK', 'CAMERA_IMAGE_CAPTURED']
  const asked = new Set<VehicleKey>()
  const ask = () => {
    const { vehicles } = useVehicles.getState()
    for (const key of asked) if (!vehicles[key]) asked.delete(key)
    for (const key of Object.keys(vehicles)) {
      if (asked.has(key)) continue
      asked.add(key)
      link.call('inspector.watch', { vehicle: key, names, hz: 50, watcher: 'photos' }).catch((e: unknown) => {
        asked.delete(key)
        console.warn('The photos taken are not shown', e)
      })
    }
  }
  useVehicles.subscribe(ask)
  link.onAttach(() => {
    asked.clear()
    ask()
  })
  link.on('watched', (m: WatchedMessage) => {
    if (!names.includes(m.name)) return
    const v = useVehicles.getState().vehicles[m.key]
    const shot = v && shotOf(m.name, m.data, v.compid)
    if (!shot) return
    const key = systemOf(v)
    usePhotos.setState(({ shots }) => ({ shots: { ...shots, [key]: withShot(shots[key] ?? [], shot) } }))
  })
}
