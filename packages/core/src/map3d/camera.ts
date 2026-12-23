/** Where the camera sits and looks. TP Scene/VehicleTracker.cs CameraRig, and Map3D.cs and Map3D.Input.cs for how it is moved. */
import { lookAt, multiply, normalize, sub, type Mat4, type Vec3 } from './matrix.ts'

export interface Camera {
  eye: Vec3
  look: Vec3
  /** degrees, in FPV only */
  roll: number
}
export interface Followed extends Vec3 { roll: number; pitch: number; yaw: number }
const RAD = Math.PI / 180

/** Behind a heading, at a distance and height from the vehicle, and `angle` degrees round it from there. */
export function chase(v: Vec3 & { yaw: number }, distance: number, height: number, angle: number): Camera {
  const heading = (v.yaw + angle + 180) * RAD
  return {
    eye: { x: v.x + Math.sin(heading) * distance, y: v.y + Math.cos(heading) * distance, z: v.z + height }, look: { x: v.x, y: v.y, z: v.z }, roll: 0,
  }
}
/** Round the vehicle from a fixed side, which its turning doesn't change. `angle` is a compass direction. */
export const orbit = (v: Vec3, distance: number, height: number, angle: number): Camera => chase({ ...v, yaw: 0 }, distance, height, angle)
/** From a point, along yaw and pitch in degrees, up positive. */
export function lookFrom(eye: Vec3, yaw: number, pitch: number): Camera {
  const across = Math.cos(pitch * RAD) * 100
  return {
    eye, look: { x: eye.x + Math.sin(yaw * RAD) * across, y: eye.y + Math.cos(yaw * RAD) * across, z: eye.z + Math.sin(pitch * RAD) * 100 }, roll: 0,
  }
}
/** From the vehicle, no lower than `minZ`: on the ground it is level with the terrain, half the view would be under it. */
export const firstPerson = (v: Followed, minZ: number): Camera =>
  ({ ...lookFrom({ x: v.x, y: v.y, z: Math.max(v.z, minZ) }, v.yaw, v.pitch), roll: v.roll })

export function viewMatrix(c: Camera): Mat4 {
  const view = lookAt(c.eye, c.look, { x: 0, y: 0, z: 1 })
  if (c.roll === 0) return view
  const cos = Math.cos(c.roll * RAD)
  const sin = Math.sin(c.roll * RAD)
  return multiply([cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], view)
}
export const forwardOf = (c: Camera): Vec3 => normalize(sub(c.look, c.eye))

/** What a drag and the wheel change */
export interface CameraPlacement { distance: number; height: number; angle: number }
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))
export const dragged = (c: CameraPlacement, dx: number, dy: number): CameraPlacement =>
  ({ ...c, angle: c.angle + dx * 0.5, height: clamp(c.height + dy * 0.005, Math.min(-5, c.height), Math.max(5, c.height)) })
/** A notch is 0.1 m, up closer, from where the camera is: no nearer than `least`. */
export const zoomed = (c: CameraPlacement, notches: number, least = 0): CameraPlacement => {
  const from = Math.max(c.distance, least)
  return { ...c, distance: clamp(from - notches * 0.1, Math.max(least, Math.min(0.1, from)), Math.max(10, from)) }
}
/**
 * How near the camera may come to a model along the ground, for its bounds in meters about the point it looks at: as far as
 * they reach and a margin, however the model is turned. TP Scene/ChaseClearance.cs.
 */
export function leastChase(low: readonly number[], high: readonly number[]): number {
  const reach = Math.max(...[...low, ...high].map(Math.abs))
  return reach + Math.max(0.2, 0.15 * reach)
}
/** Disconnected: the view is turned as if held by the hand. */
export const looked = (at: { yaw: number; pitch: number }, dx: number, dy: number): { yaw: number; pitch: number } =>
  ({ yaw: at.yaw - dx * 0.3, pitch: clamp(at.pitch + dy * 0.3, -89, 89) })

/** Terrain has a near plane by the height, for the depth buffer's precision; what is drawn over it a close one. */
export const nearPlane = (heightAboveGround: number): number => clamp(heightAboveGround * 0.05, 0.25, 25)

/**
 * The place a disconnected view is at: it follows the 2D map, at once after a jump of more than a kilometer, else when the
 * map has rested a second, so that panning doesn't keep reloading the terrain. TP Map3D.FollowMap2D.
 */
export class MapFollower {
  #last: { lat: number; lng: number } | undefined
  #changed = 0
  at: { lat: number; lng: number } | undefined
  update(map: { lat: number; lng: number } | undefined, now: number, distance: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number): { lat: number; lng: number } | undefined {
    if (!map || (map.lat === 0 && map.lng === 0)) return this.at
    if (!this.at) {
      this.#last = map
      this.#changed = now
      return (this.at = map)
    }
    const jump = distance(this.at, map) > 1000
    if (!this.#last || distance(this.#last, map) > 30) {
      this.#last = map
      this.#changed = now
    }
    if (distance(this.at, this.#last) > 30 && (jump || now - this.#changed >= 1000)) this.at = this.#last
    return this.at
  }
}
