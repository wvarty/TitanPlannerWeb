/**
 * The EGM96 geoid's height above the WGS 84 ellipsoid, to degree and order 360. TP's ExtLibs/GeoidHeightsDotNet (LGPL 3),
 * which is NIMA's F477 program. The coefficients are handed in: packages/outputs/src/data/egm96.json has them.
 */
export interface GeoidCoefficients { cc: Float32Array; cs: Float32Array; hc: Float32Array; hs: Float32Array }

const N = 360
const root = Float64Array.from({ length: 1301 }, (_, n) => Math.sqrt(n))
const inverse = Float64Array.from(root, (r) => 1 / r)

/** Meters; `c` is indexed from 1 as in the original. */
export function undulation({ cc, cs, hc, hs }: GeoidCoefficients, latDeg: number, lngDeg: number): number {
  const lat = (latDeg * Math.PI) / 180, lng = (lngDeg * Math.PI) / 180
  // the point's distance from the center, its geocentric latitude, and normal gravity there
  const e2 = 0.00669437999013, a = 6378137
  const s2 = Math.sin(lat) ** 2
  const n = a / Math.sqrt(1 - e2 * s2)
  const across = n * Math.cos(lat), up = n * (1 - e2) * Math.sin(lat)
  const re = Math.hypot(across, up)
  const gravity = (9.7803253359 * (1 + 0.00193185265246 * s2)) / Math.sqrt(1 - e2 * s2)
  const colatitude = Math.PI / 2 - Math.atan2(up, across)

  const cosT = Math.cos(colatitude), sinT = Math.sin(colatitude)
  const p = new Float64Array(((N + 1) * (N + 2)) / 2 + 1)
  const leg = new Float64Array(N + 2)
  let diagonal = 1
  for (let m = 0; m <= N; m++) {
    if (m === 1) diagonal = sinT * root[3]!
    else if (m > 1) diagonal *= root[2 * m + 1]! * inverse[2 * m]! * sinT
    leg[m] = diagonal
    if (m < N) leg[m + 1] = root[2 * m + 3]! * cosT * diagonal
    for (let k = m + 2; k <= N; k++) {
      leg[k] = root[2 * k + 1]! * inverse[k + m]! * inverse[k - m]! * (root[2 * k - 1]! * cosT * leg[k - 1]! - root[k + m - 1]! * root[k - m - 1]! * inverse[2 * k - 3]! * leg[k - 2]!)
    }
    for (let k = m; k <= N; k++) p[(k * (k + 1)) / 2 + m + 1] = leg[k]!
  }
  const sinM = new Float64Array(N + 1), cosM = new Float64Array(N + 1)
  for (let m = 0; m <= N; m++) {
    sinM[m] = Math.sin(m * lng)
    cosM[m] = Math.cos(m * lng)
  }

  const ar = a / re
  let power = ar, height = 0, correction = 0, k = 3
  for (let d = 2; d <= N; d++) {
    power *= ar
    k++
    let sum = p[k]! * hc[k]!, sumC = p[k]! * cc[k]!
    for (let m = 1; m <= d; m++) {
      k++
      sumC += p[k]! * (cc[k]! * cosM[m]! + cs[k]! * sinM[m]!)
      sum += p[k]! * (hc[k]! * cosM[m]! + hs[k]! * sinM[m]!)
    }
    correction += sumC
    height += sum * power
  }
  correction += cc[1]! + p[2]! * cc[2]! + p[3]! * (cc[3]! * cosM[1]! + cs[3]! * sinM[1]!)
  // the anomaly's correction to an undulation, and -0.53 m to refer it to WGS 84's ellipsoid
  return (height * 0.3986004418e15) / (gravity * re) + correction / 100 - 0.53
}
