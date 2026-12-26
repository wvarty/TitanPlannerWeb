/** What the FFT and Spectrogram windows work out for themselves. */
import type { FftResult, FftSource } from '@tgcs/core/api/services-logs.ts'

export const KINDS = [['best', 'The best there is'], ['batch', 'Batch samples'], ['raw', 'Raw IMU data'], ['imu', 'IMU messages']] as const
export type Kind = (typeof KINDS)[number][0]
/** TP: batches are better than raw data, and both than the few IMU messages. */
export function sourcesOf(all: readonly FftSource[], kind: Kind): FftSource[] {
  const of = (k: FftSource['kind']) => all.filter((s) => s.kind === k)
  if (kind !== 'best') return of(kind)
  return (['batch', 'raw', 'imu'] as const).map(of).find((l) => l.length > 0) ?? []
}
export const SIZES = [8, 9, 10, 11, 12, 13, 14].map((n) => 2 ** n)

/** Below this there is nothing at all: an axis of zeros is thousands of dB down, and would squash the others flat. */
export const SILENT = -400

/** The strongest frequency from `from` Hz on; undefined when there is nothing there. */
export function peakOf(r: Pick<FftResult, 'freq'>, db: ArrayLike<number>, from: number): { freq: number; db: number } | undefined {
  let best: { freq: number; db: number } | undefined
  for (let i = 0; i < r.freq.length; i++) if (r.freq[i]! >= from && db[i]! > SILENT && (!best || db[i]! > best.db)) best = { freq: r.freq[i]!, db: db[i]! }
  return best
}

/** Dark to light, so that stronger is always lighter. TP's circle of hues has the same red for the weakest and the strongest. */
const STOPS = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]] as const
export const colorTable: Uint8ClampedArray = (() => {
  const t = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) {
    const at = (i / 255) * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(at))
    for (let c = 0; c < 3; c++) t[i * 3 + c] = STOPS[k]![c]! + (STOPS[k + 1]![c]! - STOPS[k]![c]!) * (at - k)
  }
  return t
})()
export const colorScale = `linear-gradient(90deg,${STOPS.map((s) => `rgb(${s.join(' ')})`).join(',')})`
/** A picture with a column for each time and a row for each frequency, the highest on top. */
export function paintSpectrogram(db: Float32Array, columns: number, rows: number, min: number, max: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(columns * rows * 4)
  const span = Math.max(1e-6, max - min)
  for (let x = 0; x < columns; x++) for (let y = 0; y < rows; y++) {
    const v = db[x * rows + y]!
    const i = Math.max(0, Math.min(255, Math.round(((v - min) / span) * 255))) || 0
    const o = ((rows - 1 - y) * columns + x) * 4
    out[o] = colorTable[i * 3]!
    out[o + 1] = colorTable[i * 3 + 1]!
    out[o + 2] = colorTable[i * 3 + 2]!
    out[o + 3] = 255
  }
  return out
}
