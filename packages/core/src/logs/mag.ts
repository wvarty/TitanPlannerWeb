/** Compass offsets from a flown log: TP MagCalib.cs getOffsetsLog and getOffsets. */
import type { MagOffsets } from '../api/services-logs.ts'
import { fitEllipsoid, fitSphere, withoutOutliers, type Vec } from '../setup/mag-fit.ts'
import type { DataLog } from './format.ts'
import { flyer } from './query.ts'

/** TP's filter: at most 3 readings from each cube of 20, so a long hover doesn't outweigh the turns. */
class Readings {
  readonly data: Vec[] = []
  readonly #cubes = new Map<string, number>()
  old: Vec | undefined
  add(x: number, y: number, z: number): void {
    if (![x, y, z].every(Number.isFinite) || (x === 0 && y === 0 && z === 0)) return
    const cube = [x, y, z].map((v) => Math.trunc(v / 20)).join()
    const n = this.#cubes.get(cube) ?? 0
    if (n >= 3) return
    this.#cubes.set(cube, n + 1)
    this.data.push([x, y, z])
  }
  fit(compass: string): MagOffsets | undefined {
    const good = withoutOutliers(this.data)
    if (good.length < 10) return undefined
    const sphere = fitSphere(good), fit = good.length >= 100 ? fitEllipsoid(good) : sphere
    const best = fit.error <= sphere.error ? fit : sphere
    const list = (v: Vec): [number, number, number] => [v[0], v[1], v[2]]
    return {
      compass, old: this.old ? list(this.old) : null, offsets: list(best.offsets), diagonals: list(best.diagonals ?? [1, 1, 1]),
      offDiagonals: list(best.offdiagonals ?? [0, 0, 0]), error: best.error, points: good.length,
    }
  }
}
export function* magOffsets(log: DataLog): Generator<number, MagOffsets[]> {
  const all = new Map<string, Readings>()
  const of = (name: string) => {
    let r = all.get(name)
    if (!r) all.set(name, (r = new Readings()))
    return r
  }
  let n = 0
  if (log.kind === 'tlog') {
    const id = flyer(log)
    let ofs: Vec = [0, 0, 0]
    const types = ['SENSOR_OFFSETS', 'RAW_IMU', 'SCALED_IMU2', 'SCALED_IMU3'].filter((t) => log.formats.has(t))
    for (const r of log.of(...types.map((t) => `${t}[${id}]`))) {
      if (++n % 10_000 === 0) yield r.line / log.count / 2
      if (r.type === 'SENSOR_OFFSETS') {
        ofs = [r.number('mag_ofs_x'), r.number('mag_ofs_y'), r.number('mag_ofs_z')]
        of('Compass 1').old = ofs
        continue
      }
      const first = r.type === 'RAW_IMU'
      const by = first ? ofs : [0, 0, 0]
      of(first ? 'Compass 1' : `Compass ${r.type.slice(-1)}`).add(r.number('xmag') - by[0]!, r.number('ymag') - by[1]!, r.number('zmag') - by[2]!)
    }
  } else {
    for (const r of log.of(...['MAG', 'MAG2', 'MAG3'].filter((t) => log.formats.has(t)))) {
      if (++n % 10_000 === 0) yield r.line / log.count / 2
      const compass = of(`Compass ${log.hasInstances('MAG') ? Number(r.instance) + 1 : r.type.slice(3) || 1}`)
      const ofs: Vec = [r.number('OfsX'), r.number('OfsY'), r.number('OfsZ')]
      compass.old = ofs
      compass.add(r.number('MagX') - ofs[0], r.number('MagY') - ofs[1], r.number('MagZ') - ofs[2])
    }
  }
  const out: MagOffsets[] = []
  let done = 0
  for (const [name, r] of [...all].sort(([a], [b]) => (a < b ? -1 : 1))) {
    yield 0.5 + ++done / all.size / 2
    const fit = r.fit(name)
    if (fit) out.push(fit)
  }
  if (out.length === 0) throw new Error('The log does not contain enough compass data')
  return out
}
