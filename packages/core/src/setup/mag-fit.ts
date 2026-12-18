/**
 * Compass offsets fitted by the app to what a compass reads as the vehicle is turned around, for vehicles that can't calibrate
 * themselves. TP MagCalib.cs: a sphere, then an ellipsoid where the vehicle has parameters for one (least squares,
 * Levenberg-Marquardt as TP's alglib).
 */
export type Vec = readonly [number, number, number]
export interface MagFit {
  offsets: Vec
  radius: number
  diagonals?: Vec | undefined
  offdiagonals?: Vec | undefined
  /** the root mean square of what it is off by */
  error: number
}
/** Where a live calibration of one compass is. */
export interface LiveFit {
  /** from 1 */
  compass: number
  samples: number
  error?: number | undefined
  offsets?: Vec | undefined
  /** of 20 directions around it, those it has been turned to */
  covered: number
}
export const DIRECTIONS = 20

const length = (v: Vec) => Math.hypot(v[0], v[1], v[2])

/** Solves a small symmetric system by elimination; undefined when it has no single answer. */
function solve(a: number[][], b: number[]): number[] | undefined {
  const n = b.length, m = a.map((row, i) => [...row, b[i]!])
  for (let i = 0; i < n; i++) {
    let best = i
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[best]![i]!)) best = r
    ;[m[i], m[best]] = [m[best]!, m[i]!]
    const p = m[i]![i]!
    if (Math.abs(p) < 1e-12) return undefined
    for (let r = 0; r < n; r++) {
      if (r === i) continue
      const k = m[r]![i]! / p
      for (let c = i; c <= n; c++) m[r]![c]! -= k * m[i]![c]!
    }
  }
  return m.map((row, i) => row[n]! / row[i]!)
}
function minimize(x0: readonly number[], residuals: (x: readonly number[]) => number[]): { x: number[]; rms: number } {
  let x = [...x0], r = residuals(x), lambda = 1e-3
  const cost = (v: number[]) => v.reduce((s, e) => s + e * e, 0)
  let c = cost(r)
  for (let it = 0; it < 100; it++) {
    const n = x.length
    const J = x.map((v, j) => {
      const h = Math.max(1e-6, Math.abs(v) * 1e-6)
      const moved = residuals(x.map((w, k) => (k === j ? w + h : w)))
      return moved.map((e, i) => (e - r[i]!) / h)
    })
    const A = J.map((p) => J.map((q) => p.reduce((s, e, i) => s + e * q[i]!, 0)))
    const g = J.map((p) => -p.reduce((s, e, i) => s + e * r[i]!, 0))
    let better = false
    for (let t = 0; t < 10 && !better; t++) {
      const step = solve(A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v))), g)
      const next = step && x.map((v, i) => v + step[i]!)
      const nr = next && residuals(next), nc = nr ? cost(nr) : Infinity
      if (next && nr && nc < c) {
        better = c - nc > 1e-12 * c
        x = next
        r = nr
        c = nc
        lambda /= 10
        if (!better) return { x, rms: Math.sqrt(c / r.length) }
      } else lambda *= 10
    }
    if (!better || n === 0) break
  }
  return { x, rms: Math.sqrt(c / Math.max(1, r.length)) }
}

/** The offsets are what is added to a reading to center it. */
export function fitSphere(data: readonly Vec[]): MagFit {
  const mean = data.reduce((s, d) => s + length(d), 0) / data.length
  const { x, rms } = minimize([0, 0, 0, mean], (p) => data.map((d) => p[3]! - length([d[0] + p[0]!, d[1] + p[1]!, d[2] + p[2]!])))
  return { offsets: [x[0]!, x[1]!, x[2]!], radius: x[3]!, error: rms }
}
const apply = (d: Vec, o: Vec, g: Vec, q: Vec): Vec => {
  const x = d[0] + o[0], y = d[1] + o[1], z = d[2] + o[2]
  return [g[0] * x + q[0] * y + q[1] * z, q[0] * x + g[1] * y + q[2] * z, q[1] * x + q[2] * y + g[2] * z]
}
/** As ArduPilot applies COMPASS_DIA and COMPASS_ODI, its diagonals scaled so that their length is the root of 3. */
export function fitEllipsoid(data: readonly Vec[]): MagFit {
  const sphere = fitSphere(data)
  const scaled = (g: Vec): Vec => {
    const k = Math.sqrt(3) / length(g)
    return [g[0] * k, g[1] * k, g[2] * k]
  }
  const v3 = (x: readonly number[], at: number): Vec => [x[at]!, x[at + 1]!, x[at + 2]!]
  // the offsets stay free, and the radius: the sphere's are only near where the field is distorted
  const { x, rms } = minimize([...sphere.offsets, 1, 1, 1, 0, 0, 0, sphere.radius], (p) => data.map((d) => p[9]! - length(apply(d, v3(p, 0), scaled(v3(p, 3)), v3(p, 6)))))
  return { offsets: v3(x, 0), diagonals: scaled(v3(x, 3)), offdiagonals: v3(x, 6), radius: x[9]!, error: rms }
}
/** Without the sixteenth that reads strongest. */
export const withoutOutliers = (data: readonly Vec[]): Vec[] => [...data].sort((a, b) => length(a) - length(b)).slice(0, data.length - Math.floor(data.length / 16))

/** Of TP's 20 points around the sphere, how many have a reading near them. */
export function coverage(data: readonly Vec[], fit: MagFit): number {
  const near = fit.radius / 3
  let hit = 0
  for (let j = 0; j <= 3; j++)
    for (let i = 0; i <= 4; i++) {
      const theta = (Math.PI * (j + 0.5)) / 3, phi = (2 * Math.PI * i) / 4
      const p: Vec = [Math.sin(theta) * Math.cos(phi) * fit.radius - fit.offsets[0], Math.sin(theta) * Math.sin(phi) * fit.radius - fit.offsets[1], Math.cos(theta) * fit.radius - fit.offsets[2]]
      if (data.some((d) => length([p[0] - d[0], p[1] - d[1], p[2] - d[2]]) < near)) hit++
    }
  return hit
}

/** The readings of one compass, at most three from about the same direction. */
export class MagSamples {
  readonly data: Vec[] = []
  readonly #seen = new Map<string, number>()
  add(v: Vec): boolean {
    if (v[0] === 0 && v[1] === 0 && v[2] === 0) return false
    const cell = v.map((a) => Math.trunc(a / 20)).join()
    const n = (this.#seen.get(cell) ?? 0) + 1
    this.#seen.set(cell, n)
    if (n > 3) return false
    this.data.push(v)
    return true
  }
  /** a range that doesn't have 0 in it is not a compass's that was turned around */
  get sane(): boolean {
    return [0, 1, 2].every((i) => this.data.some((d) => d[i]! >= 0) && this.data.some((d) => d[i]! <= 0))
  }
}
