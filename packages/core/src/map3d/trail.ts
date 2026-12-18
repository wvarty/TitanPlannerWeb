/** The path flown, and how it is smoothed and led into the vehicle. TP Overlays/VehicleOverlay.cs. */
import type { WorldFrame } from './frame.ts'
import type { Vec3 } from './matrix.ts'

/** Frames with a height to wait for, so that the trail doesn't start at 0 m */
const STABLE_FRAMES = 30
/** The moving averages' widths: the altitude is noisier */
const WINDOW = 20
const WINDOW_Z = 60
const TAIL = 24

export class Trail {
  /** x, y in UTM and z, in a ring */
  #points = new Float64Array(3 * 64)
  #start = 0
  #count = 0
  #zoneVersion = -1
  #stable = 0

  get count(): number {
    return this.#count
  }
  clear(): void {
    this.#start = this.#count = this.#stable = 0
  }
  /** Once a frame, while it is armed. */
  record(frame: WorldFrame, at: Vec3, enabled: boolean, armed: boolean, max: number): void {
    if (!enabled || !armed || at.z < 0.5) {
      this.#stable = 0
      return
    }
    if (++this.#stable < STABLE_FRAMES) return
    if (this.#zoneVersion !== frame.zoneVersion) {
      this.#start = this.#count = 0
      this.#zoneVersion = frame.zoneVersion
    }
    const capacity = this.#points.length / 3
    if (this.#count === capacity && capacity < max) {
      const grown = new Float64Array(3 * Math.min(max, capacity * 2))
      for (let i = 0; i < this.#count; i++) grown.set(this.#at(i), i * 3)
      this.#points = grown
      this.#start = 0
    }
    const room = Math.min(max, this.#points.length / 3)
    if (this.#count >= room) {
      const over = this.#count - room + 1
      this.#start = (this.#start + over) % (this.#points.length / 3)
      this.#count -= over
    }
    this.#points.set([at.x + frame.originE, at.y + frame.originN, at.z], ((this.#start + this.#count) % (this.#points.length / 3)) * 3)
    this.#count++
  }
  #at(i: number): Float64Array {
    const o = ((this.#start + i) % (this.#points.length / 3)) * 3
    return this.#points.subarray(o, o + 3)
  }

  /**
   * x, y, z of the line in the scene, the vehicle last; empty when there is none. `velocity`: m/s north, east, down. Smoothed, the
   * newest points have no later ones to be averaged with, so the trail is drawn to where its average is whole and from there
   * on a curve that leaves along it and arrives along the vehicle's velocity.
   */
  line(frame: WorldFrame, vehicle: Vec3, smooth: boolean, velocity: { x: number; y: number; z: number }): number[] {
    const n = this.#count
    if (n < 2 || this.#zoneVersion !== frame.zoneVersion) return []
    const out: number[] = []
    if (!smooth) {
      for (let i = 0; i < n; i++) {
        const p = this.#at(i)
        out.push(p[0]! - frame.originE, p[1]! - frame.originN, p[2]!)
      }
      out.push(vehicle.x, vehicle.y, vehicle.z)
      return out
    }
    const sums = [new Float64Array(n + 1), new Float64Array(n + 1), new Float64Array(n + 1)] as const
    const origin = [frame.originE, frame.originN, 0]
    for (let i = 0; i < n; i++) {
      const p = this.#at(i)
      for (let k = 0; k < 3; k++) sums[k]![i + 1] = sums[k]![i]! + p[k]! - origin[k]!
    }
    const end = Math.max(0, n - 1 - WINDOW_Z / 2)
    for (let i = 0; i <= end; i++) {
      // near an end the window narrows on both sides, so it stays in the middle and doesn't lag
      const toEnd = Math.min(i, n - 1 - i)
      for (let k = 0; k < 3; k++) {
        const half = Math.min((k === 2 ? WINDOW_Z : WINDOW) / 2, toEnd)
        out.push((sums[k]![i + half + 1]! - sums[k]![i - half]!) / (2 * half + 1))
      }
    }
    tail(out, end, vehicle, { x: velocity.y, y: velocity.x, z: -velocity.z })
    return out
  }
}

/** A cubic Hermite from the trail's end to the vehicle; the velocity in the scene's axes. */
function tail(out: number[], end: number, vehicle: Vec3, velocity: Vec3): void {
  const point = (i: number) => ({ x: out[3 * i]!, y: out[3 * i + 1]!, z: out[3 * i + 2]! })
  const from = point(end)
  const gap = { x: vehicle.x - from.x, y: vehicle.y - from.y, z: vehicle.z - from.z }
  const chord = Math.hypot(gap.x, gap.y, gap.z)
  if (chord < 0.01) return void out.push(vehicle.x, vehicle.y, vehicle.z)
  // both as long as the gap, for an even curve; straight over it where there is no direction
  const scaled = (v: Vec3, least: number) => {
    const l = Math.hypot(v.x, v.y, v.z)
    return l < least ? gap : { x: (v.x * chord) / l, y: (v.y * chord) / l, z: (v.z * chord) / l }
  }
  const back = point(Math.max(0, end - 5))
  const a = scaled({ x: from.x - back.x, y: from.y - back.y, z: from.z - back.z }, 1e-9)
  const b = scaled(velocity, 0.5)
  for (let k = 1; k <= TAIL; k++) {
    const t = k / TAIL, t2 = t * t, t3 = t2 * t
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2
    for (const c of ['x', 'y', 'z'] as const) out.push(h00 * from[c] + h10 * a[c] + h01 * vehicle[c] + h11 * b[c])
  }
}

const LINE = 100
const ARC = 200
const ARC_SEGMENTS = 50
const RAD = Math.PI / 180
/** A line of 100 m from the vehicle along a bearing, climbing with the pitch, in degrees. */
export const directionLine = (v: Vec3, bearing: number, pitch: number): number[] => {
  const across = LINE * Math.cos(pitch * RAD)
  return [v.x, v.y, v.z, v.x + Math.sin(bearing * RAD) * across, v.y + Math.cos(bearing * RAD) * across, v.z + LINE * Math.sin(pitch * RAD)]
}
/** 200 m, or half a turn, of the circle it turns on; a negative radius is to the left. Empty for a meter or less. */
export function turnArc(v: Vec3, course: number, radius: number, pitch: number): number[] {
  const r = Math.abs(radius)
  if (!(r > 1) || !Number.isFinite(r)) return []
  const side = radius > 0 ? 1 : -1
  const to = course * RAD + (side * Math.PI) / 2
  const across = r * Math.cos(pitch * RAD)
  const cx = v.x + Math.sin(to) * across
  const cy = v.y + Math.cos(to) * across
  const step = Math.min(Math.PI, ARC / r) / ARC_SEGMENTS
  const out = [v.x, v.y, v.z]
  for (let i = 1; i <= ARC_SEGMENTS; i++) {
    const angle = to + Math.PI + side * step * i
    out.push(cx + Math.sin(angle) * across, cy + Math.cos(angle) * across, v.z + r * step * Math.sin(pitch * RAD) * i)
  }
  return out
}
