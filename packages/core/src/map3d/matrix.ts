/** The little matrix math the 3D map needs outside the graphics library. 4x4, by column, as WebGL has them. */
export type Mat4 = number[]
export interface Vec3 { x: number; y: number; z: number }

export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z)
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a) || 1
  return { x: a.x / l, y: a.y / l, z: a.z / l }
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16)
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!
  }
  return out
}
/** `fovY` in radians */
export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2)
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]
}
export function lookAt(eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  const z = normalize(sub(eye, target))
  const x = normalize(cross(up, z))
  const y = cross(z, x)
  return [x.x, y.x, z.x, 0, x.y, y.y, z.y, 0, x.z, y.z, z.z, 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]
}

/** The six planes a view lies between. A point is inside where a·x + b·y + c·z + d is at least 0 for all of them. TP Frustum.cs. */
export class Frustum {
  readonly #p: Float64Array
  constructor(viewProjection: Mat4) {
    const m = viewProjection
    this.#p = new Float64Array(24)
    for (let axis = 0; axis < 3; axis++) {
      for (let k = 0; k < 4; k++) {
        this.#p[axis * 8 + k] = m[k * 4 + 3]! + m[k * 4 + axis]!
        this.#p[axis * 8 + 4 + k] = m[k * 4 + 3]! - m[k * 4 + axis]!
      }
    }
  }
  /** True unless the box is wholly outside one of the planes */
  intersectsBox(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): boolean {
    const p = this.#p
    for (let o = 0; o < 24; o += 4) {
      const a = p[o]!
      const b = p[o + 1]!
      const c = p[o + 2]!
      // the corner furthest along the plane's normal
      if (a * (a >= 0 ? maxX : minX) + b * (b >= 0 ? maxY : minY) + c * (c >= 0 ? maxZ : minZ) + p[o + 3]! < 0) return false
    }
    return true
  }
}

/** Where a point comes out on a screen of this size, from its top left; undefined behind the camera. */
export function toScreen(viewProjection: Mat4, p: Vec3, width: number, height: number): { x: number; y: number } | undefined {
  const m = viewProjection
  const w = m[3]! * p.x + m[7]! * p.y + m[11]! * p.z + m[15]!
  if (w <= 0) return undefined
  return {
    x: ((m[0]! * p.x + m[4]! * p.y + m[8]! * p.z + m[12]!) / w + 1) / 2 * width,
    y: (1 - (m[1]! * p.x + m[5]! * p.y + m[9]! * p.z + m[13]!) / w) / 2 * height,
  }
}
