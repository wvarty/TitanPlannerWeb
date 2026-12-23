/** The vehicles' models. TP Rendering/STLModelLoader.cs. */
import { MAV_TYPE } from '../mavlink/generated/enums.ts'

export const MODEL_NAMES = ['plane', 'quadplane', 'copter', 'helicopter', 'rover', 'boat', 'sub'] as const
export type ModelName = (typeof MODEL_NAMES)[number]

const T = MAV_TYPE
const COPTERS: ReadonlySet<number> = new Set([T.QUADROTOR, T.HEXAROTOR, T.OCTOROTOR, T.TRICOPTER, T.COAXIAL, T.DODECAROTOR])
const VTOLS: ReadonlySet<number> = new Set(Object.entries(T).flatMap(([name, type]) => (name.startsWith('VTOL_') ? [type as number] : [])))
/** TP Common.IsPlane */
export const isPlaneType = (type: number): boolean => type === T.FIXED_WING || VTOLS.has(type)
/** `quadEnabled`: Q_ENABLE is 1, for a quadplane that says it is a plane. */
export function modelFor(type: number, quadEnabled: boolean): ModelName {
  if (COPTERS.has(type)) return 'copter'
  if (VTOLS.has(type)) return 'quadplane'
  switch (type) {
    case T.HELICOPTER: return 'helicopter'
    case T.GROUND_ROVER: return 'rover'
    case T.SURFACE_BOAT: return 'boat'
    case T.SUBMARINE: return 'sub'
    default: return type === T.FIXED_WING && quadEnabled ? 'quadplane' : 'plane'
  }
}

/** x, y, z of three corners for each triangle, in millimeters; the nose along +y, right +x */
export type Triangles = Float32Array

/** An STL file, text or binary. Turned by -90° about the vertical, as TP does. Throws when it is none. */
export function parseStl(bytes: Uint8Array): Triangles {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // a binary one may start with "solid" too, so the size decides
  const count = bytes.length >= 84 ? view.getUint32(80, true) : 0
  if (count > 0 && bytes.length === 84 + count * 50) {
    const out = new Float32Array(count * 9)
    for (let t = 0; t < count; t++)
      for (let k = 0; k < 9; k += 3) {
        const at = 84 + t * 50 + 12 + k * 4
        turned(out, t * 9 + k, view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true))
      }
    return checked(out)
  }
  const values: number[] = []
  const text = new TextDecoder().decode(bytes)
  for (const m of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) values.push(Number(m[1]), Number(m[2]), Number(m[3]))
  if (values.length === 0 || values.length % 9 !== 0) throw new Error('This is not an STL file')
  const out = new Float32Array(values.length)
  for (let i = 0; i < values.length; i += 3) turned(out, i, values[i]!, values[i + 1]!, values[i + 2]!)
  return checked(out)
}
function turned(out: Float32Array, at: number, x: number, y: number, z: number): void {
  out[at] = y
  out[at + 1] = -x
  out[at + 2] = z
}
function checked(t: Float32Array): Float32Array {
  if (!t.every(Number.isFinite)) throw new Error('This STL file has corners that are not numbers')
  return t
}

/** Our models on disk: a float32 with the size of a step in mm, then int16 x, y, z. An eighth of the STL's size. */
export function packModel(t: Triangles): Uint8Array {
  let most = 0
  for (const v of t) most = Math.max(most, Math.abs(v))
  const step = most / 32767 || 1
  const out = new DataView(new ArrayBuffer(4 + t.length * 2))
  out.setFloat32(0, step, true)
  t.forEach((v, i) => out.setInt16(4 + i * 2, Math.round(v / step), true))
  return new Uint8Array(out.buffer)
}
export function unpackModel(b: ArrayBuffer): Triangles {
  const view = new DataView(b)
  const step = view.getFloat32(0, true)
  return Float32Array.from({ length: (b.byteLength - 4) >> 1 }, (_, i) => view.getInt16(4 + i * 2, true) * step)
}
/** A normal for each corner, its triangle's */
export function flatNormals(t: Triangles): Float32Array {
  const out = new Float32Array(t.length)
  for (let i = 0; i + 8 < t.length; i += 9) {
    const ax = t[i + 3]! - t[i]!, ay = t[i + 4]! - t[i + 1]!, az = t[i + 5]! - t[i + 2]!
    const bx = t[i + 6]! - t[i]!, by = t[i + 7]! - t[i + 1]!, bz = t[i + 8]! - t[i + 2]!
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx
    const l = Math.hypot(x, y, z) || 1
    for (let k = 0; k < 9; k += 3) out.set([x / l, y / l, z / l], i + k)
  }
  return out
}
