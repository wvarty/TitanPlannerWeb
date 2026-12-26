import { expect, it } from 'vitest'
import { LOG_FORMATS, type FftSource } from '@tgcs/core/api/services-logs.ts'
import { formats, formatOf, takes } from '../src/logs/formats.ts'
import { colorTable, paintSpectrogram, peakOf, sourcesOf } from '../src/logs/spectrum.ts'
import { parseScp } from '../src/logs/ssh.ts'

const source = (id: string, kind: FftSource['kind']): FftSource => ({ id, name: id, kind, sensor: 'GYR', instance: 0, rate: 1000, samples: 9000 })
it('takes the best data a log has unless told', () => {
  const all = [source('i', 'imu'), source('r', 'raw'), source('b', 'batch')]
  expect(sourcesOf(all, 'best').map((s) => s.id)).toEqual(['b'])
  expect(sourcesOf(all.slice(0, 2), 'best').map((s) => s.id)).toEqual(['r'])
  expect(sourcesOf(all, 'imu').map((s) => s.id)).toEqual(['i'])
  expect(sourcesOf([], 'best')).toEqual([])
})
it('finds the strongest frequency past the movement of the vehicle', () => {
  const freq = Float64Array.from([0, 2, 50, 80, 120])
  expect(peakOf({ freq }, [0, -1, -40, -20, -30], 5)).toEqual({ freq: 80, db: -20 })
  expect(peakOf({ freq }, [0, 0, NaN, -Infinity, -6476], 5)).toBeUndefined()
})
it('paints stronger as lighter, with the highest frequency on top', () => {
  const light = (i: number) => colorTable[i * 3]! * 0.3 + colorTable[i * 3 + 1]! * 0.59 + colorTable[i * 3 + 2]! * 0.11
  for (let i = 1; i < 256; i++) expect(light(i)).toBeGreaterThanOrEqual(light(i - 1) - 0.6)
  // one column, two rows: the low frequency is strong
  const p = paintSpectrogram(Float32Array.from([-20, -200]), 1, 2, -80, -20)
  expect([...p.slice(0, 3)]).toEqual([...colorTable.slice(0, 3)])
  expect([...p.slice(4, 7)]).toEqual([...colorTable.slice(255 * 3)])
  expect([...paintSpectrogram(Float32Array.from([NaN]), 1, 1, -80, -20)]).toEqual([0, 0, 4, 255])
})
it('has every format the services make, and knows which logs it is made of', () => {
  expect(formats.map((f) => f.to).sort()).toEqual([...LOG_FORMATS].sort())
  expect(takes(formatOf('log'), '/a.b/1.BIN')).toBe(true)
  expect(takes(formatOf('rtcm'), '/a/1.bin')).toBe(false)
  expect(takes(formatOf('kmz'), '/a.tlog/none')).toBe(false)
})
it('reads the line TP asks for', () => {
  expect(parseScp('user:edison@10.0.1.128:/home/user/dflogger/dataflash/')).toEqual({ user: 'user', password: 'edison', host: '10.0.1.128', port: 22, folder: '/home/user/dflogger/dataflash/' })
  // TP cuts a password at its last colon
  expect(parseScp('root:a:b@c@h:2222/log/')).toEqual({ user: 'root', password: 'a:b@c', host: 'h', port: 2222, folder: '/log/' })
  expect(parseScp('10.0.1.128')).toBeUndefined()
})
