/** Calibrates compasses by what the app hears, for a vehicle that can't by itself. TP MagCalib.cs DoGUIMagCalib. */
import { CancelledError, writeParam, type Link, type Vehicle } from '../link/index.ts'
import { MAV_DATA_STREAM } from '../mavlink/generated/enums.ts'
import { coverage, fitEllipsoid, fitSphere, MagSamples, withoutOutliers, type LiveFit } from '../setup/mag-fit.ts'

/** By compass: what its parameters are called. */
const AXES = ['X', 'Y', 'Z'] as const
const names = (n: number, what: 'OFS' | 'DIA' | 'ODI') => AXES.map((a) => `COMPASS_${what}${n === 1 ? '' : n}_${a}`)

export class LiveCompass {
  readonly #link: Link
  readonly #v: Vehicle
  constructor(link: Link, v: Vehicle) {
    this.#link = link
    this.#v = v
  }
  #stream(hz: number): void {
    this.#link.send('REQUEST_DATA_STREAM', {
      target_system: this.#v.sysid, target_component: this.#v.compid, req_message_rate: hz, start_stop: 1, req_stream_id: MAV_DATA_STREAM.RAW_SENSORS,
    }, this.#v)
  }
  async #write(list: [string, number][]): Promise<void> {
    for (const [name, value] of list) if (this.#v.params.has(name)) await writeParam(this.#link, this.#v, name, value, true)
  }
  /** `until`: either way it ends; `cancelled`: what was there is put back. */
  async run(until: AbortSignal, cancelled: AbortSignal, progress: (p: LiveFit[]) => void): Promise<LiveFit[]> {
    const link = this.#link, v = this.#v
    const compasses = [1, 2, 3].filter((n) => v.params.has(names(n, 'OFS')[0]!))
    const all = ['COMPASS_LEARN', ...compasses.flatMap((n) => [...names(n, 'OFS'), ...names(n, 'DIA'), ...names(n, 'ODI')])]
    const before = all.flatMap((n): [string, number][] => (v.params.has(n) ? [[n, v.params.get(n)!.value]] : []))
    const samples = new Map(compasses.map((n) => [n, new MagSamples()]))
    const offs: (() => void)[] = []
    try {
      // what it reads has its offsets in it, so they go first
      await this.#write([['COMPASS_LEARN', 0], ...compasses.flatMap((n): [string, number][] => [
        ...names(n, 'OFS').map((a): [string, number] => [a, 0]), ...names(n, 'DIA').map((a): [string, number] => [a, 1]), ...names(n, 'ODI').map((a): [string, number] => [a, 0]),
      ])])
      const add = (n: number) => (d: { xmag: number; ymag: number; zmag: number }) => void samples.get(n)?.add([d.xmag, d.ymag, d.zmag])
      offs.push(link.subscribe('RAW_IMU', v, add(1)), link.subscribe('SCALED_IMU2', v, add(2)), link.subscribe('SCALED_IMU3', v, add(3)))
      this.#stream(50)
      const last = () => compasses.map((compass): LiveFit => {
        const { data } = samples.get(compass)!
        if (data.length <= 100) return { compass, samples: data.length, covered: 0 }
        const fit = fitSphere(data)
        return { compass, samples: data.length, covered: coverage(data, fit), error: fit.error, offsets: fit.offsets }
      })
      while (!until.aborted) {
        await new Promise<void>((r) => void setTimeout(r, 1000))
        if (!link.isOpen) throw new Error('The link closed')
        this.#stream(50)
        progress(last())
      }
      if (cancelled.aborted) throw new CancelledError()
      const found: LiveFit[] = []
      const writes: [string, number][] = []
      for (const compass of compasses) {
        const s = samples.get(compass)!
        // a compass that isn't there reads nothing
        if (s.data.length === 0 && compass > 1) continue
        if (s.data.length < 10) throw new Error('There were not enough readings. Turn the vehicle around every axis.')
        if (!s.sane) throw new Error('Bad compass raw values. Check for magnetic interference.')
        const data = withoutOutliers(s.data)
        const fit = v.params.has(names(compass, 'DIA')[0]!) ? fitEllipsoid(data) : fitSphere(data)
        found.push({ compass, samples: data.length, covered: coverage(data, fit), error: fit.error, offsets: fit.offsets })
        const set = (what: 'OFS' | 'DIA' | 'ODI', v3: readonly number[] | undefined) => writes.push(...(v3 ? names(compass, what).map((n, i): [string, number] => [n, v3[i]!]) : []))
        set('OFS', fit.offsets)
        set('DIA', fit.diagonals)
        set('ODI', fit.offdiagonals)
      }
      await this.#write(writes)
      return found
    } catch (e) {
      // TP leaves them at 0
      if (link.isOpen) await this.#write(before)
      throw e
    } finally {
      for (const off of offs) off()
      this.#stream(Math.max(0, link.config.rates.sensors))
    }
  }
}
