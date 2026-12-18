/** Spectra of known signals. TP has no tests of its FFT; the real batches were compared with numpy's (docs/parity/logs.md). */
import { describe, expect, it } from 'vitest'
import { BinLog } from '../../src/logs/bin.ts'
import { Fft, fftSources, samplesOf, spectrogram, spectrogramColor, spectrum, wavSamples } from '../../src/logs/fft.ts'
import { drain } from '../../src/logs/format.ts'
import { LogWriter } from './writer.ts'

const sine = (n: number, rate: number, hz: number, amplitude = 1, offset = 0) => Float64Array.from({ length: n }, (_, i) => offset + amplitude * Math.sin((2 * Math.PI * hz * i) / rate))
const peak = (m: ArrayLike<number>, from = 3) => Array.from(m).reduce((best, v, i, a) => (i >= from && v > a[best]! ? i : best), from)

/** Batches of both sensors, GYR messages with a pause, and IMU messages. */
function fastLog(): BinLog {
  const w = new LogWriter()
  w.define(10, 'ISBH', 'QHBBHHQf', 'TimeUS,N,type,instance,mul,smp_cnt,SampleUS,smp_rate').define(11, 'ISBD', 'QHHaaa', 'TimeUS,N,seqno,x,y,z')
  w.define(12, 'GYR', 'QBQfff', 'TimeUS,I,SampleUS,GyrX,GyrY,GyrZ').define(13, 'IMU', 'QBffffff', 'TimeUS,I,GyrX,GyrY,GyrZ,AccX,AccY,AccZ')
  w.define(177, 'UNIT', 'QbZ', 'TimeUS,Id,Label').define(179, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')
  w.write('FMTU', 0, 12, 's#sEEE', 'F-F000').write('FMTU', 0, 13, 's#EEEooo', 'F-000000')
  const wave = sine(1024, 2000, 250, 2)
  for (let n = 0; n < 4; n++) {
    const type = n % 2, at = 1e6 + n * 1e6
    w.write('ISBH', at, n, type, 0, 1000, 1024, at, 2000)
    for (let k = 0; k < 32; k++) {
      // one part of the last batch was lost
      if (n === 3 && k === 5) continue
      const part = Array.from(wave.subarray(k * 32, k * 32 + 32), (v) => Math.round(v * 1000))
      w.write('ISBD', at, n, k, part, part.map((v) => v / 2), part.map(() => 0))
    }
  }
  const slow = sine(4096, 1000, 125, 0.5, 3)
  for (let i = 0; i < 4096; i++) {
    const at = 10e6 + i * 1000 + (i >= 2048 ? 5e6 : 0)
    w.write('GYR', at, 0, at, slow[i]!, 0, 0)
    if (i % 4 === 0) w.write('IMU', at, 0, slow[i]!, 0, 0, 0, 0, 9.8)
  }
  return BinLog.from(w.toArray())
}

describe('FFT', () => {
  it('gives the amplitude of a sine at its frequency, 0 dB for 1', () => {
    const fft = new Fft(1024), out = new Float64Array(512)
    fft.magnitudes(sine(1024, 1024, 100), 0, out)
    expect(peak(out)).toBe(100)
    expect(out[100]).toBeCloseTo(1, 6)
    expect(out[99]).toBeCloseTo(0.5, 6)
    expect(out[300]).toBeLessThan(1e-9)
    expect(() => new Fft(1000)).toThrow('power of 2')
  })
  it('agrees with the sum it stands for', () => {
    const x = Float64Array.from({ length: 64 }, (_, i) => ((i * 7919) % 101) / 50 - 1), out = new Float64Array(32)
    new Fft(64).magnitudes(x, 0, out)
    for (const k of [0, 1, 7, 31]) {
      let re = 0, im = 0
      for (let i = 0; i < 64; i++) {
        const v = (x[i]! * 2 * (1 - Math.cos((2 * Math.PI * i) / 64))) / 64
        re += v * Math.cos((2 * Math.PI * i * k) / 64)
        im -= v * Math.sin((2 * Math.PI * i * k) / 64)
      }
      expect(out[k]).toBeCloseTo(Math.hypot(re, im), 10)
    }
  })
  const log = fastLog()
  it('finds what a log has, at its own rate', () => {
    expect(fftSources(log).map((s) => [s.id, s.name, s.rate, s.samples])).toEqual([
      ['batch:ACC:0', 'ACC1 batches', 2000, 2048], ['batch:GYR:0', 'GYR1 batches', 2000, 2048],
      ['raw:GYR:GYR[0]', 'GYR1', 1000, 4096], ['imu:ACC:IMU[0]', 'IMU1 ACC', 250, 1024], ['imu:GYR:IMU[0]', 'IMU1 GYR', 250, 1024],
    ])
  })
  it('reads batches in their unit, without the one that lost a part', () => {
    const gyro = drain(samplesOf(log, 'batch:GYR:0'))
    expect(gyro.runs).toHaveLength(1)
    const s = drain(samplesOf(log, 'batch:ACC:0'))
    expect(s.runs.map((r) => r.time)).toEqual([1000, 3000])
    const r = drain(spectrum(s, 4096))
    expect(r).toMatchObject({ size: 1024, windows: 2, rate: 2000 })
    expect(r.freq[peak(r.axes[0]!.magnitude)]).toBe(250)
    expect(r.axes.map((a) => [a.name, Number(a.magnitude[128]!.toFixed(2))])).toEqual([['AccX', 2], ['AccY', 1], ['AccZ', 0]])
    expect(r.axes[0]!.db[128]).toBeCloseTo(6.02, 1)
  })
  it('never joins samples over a pause', () => {
    const s = drain(samplesOf(log, 'raw:GYR:GYR[0]'))
    expect(s.runs.map((r) => r.axes[0]!.length)).toEqual([2048, 2048])
    const r = drain(spectrum(s, 1024))
    expect(r.windows).toBe(4)
    expect(r.freq[peak(r.axes[0]!.magnitude)]).toBe(125)
    expect(drain(samplesOf(log, 'raw:GYR:GYR[0]', 0, 11_000)).runs[0]!.axes[0]).toHaveLength(1001)
  })
  it('draws a spectrogram, as long as there are samples', () => {
    const g = drain(spectrogram(drain(samplesOf(log, 'raw:GYR:GYR[0]')), 0, 256))
    expect(g.freq).toHaveLength(128)
    expect(g.times).toHaveLength(2 * 29)
    expect(g.times[0]).toBeCloseTo(10_128, 6)
    expect(g.db).toHaveLength(58 * 128)
    expect(g.freq[peak(g.db.subarray(0, 128))]).toBe(125)
    expect(() => drain(spectrum(drain(samplesOf(log, 'raw:GYR:GYR[0]', 0, 1)), 256))).toThrow('too few samples')
    expect(spectrogramColor(-20)).toEqual([191, 64, 64])
    expect(spectrogramColor(-80)).toEqual([191, 64, 64])
    expect(spectrogramColor(-50)[0]).toBe(64)
  })
  it('reads a recording, its first channel', () => {
    const n = 2048, b = new Uint8Array(44 + n * 4), v = new DataView(b.buffer), word = (at: number, s: string) => b.set(new TextEncoder().encode(s), at)
    word(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true)
    v.setUint32(24, 8192, true); v.setUint32(28, 8192 * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, n * 4, true)
    sine(n, 8192, 440, 1000).forEach((x, i) => v.setInt16(44 + i * 4, Math.round(x), true))
    const r = drain(spectrum(wavSamples(b), 1024))
    expect(r.freq[peak(r.axes[0]!.magnitude)]).toBe(440)
    expect(r.axes[0]!.magnitude[55]).toBeCloseTo(1000, 0)
    v.setUint16(34, 24, true)
    expect(() => wavSamples(b)).toThrow('16-bit')
    expect(() => wavSamples(b.subarray(1))).toThrow("isn't a WAV")
  })
})
