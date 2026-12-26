/** Geotag Photos end to end on files: a made-up flight of 10 positions and 5 photos. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { encodeV2, type MavMessageName, type MavMessages } from '@tgcs/core/mavlink/index.ts'
import type { GeotagProgress } from '@tgcs/core/api/services-geotag.ts'
import { exifTime, readPhoto } from '@tgcs/core/geotag/index.ts'
import { gpsTimeToEpoch } from '@tgcs/core/logs/index.ts'
import { geotagHandlers } from '../../src/geotag/index.ts'
import { readFlight } from '../../src/geotag/log.ts'
import { put, tempDir } from '../helpers.ts'

const WEEK = 2300
const TOW = 100_000_000
const at = (s: number) => gpsTimeToEpoch(WEEK, TOW + s * 1000)
const LAT = -35.36

/** A photo of one gray dot with the time it was taken. */
function photo(time: number): Uint8Array {
  const text = new TextEncoder().encode(exifTime(time) + '\0')
  const tiff = new Uint8Array(64)
  const v = new DataView(tiff.buffer)
  tiff.set([0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0])
  const entry = (o: number, tag: number, type: number, n: number, value: number) => { v.setUint16(o, tag, true); v.setUint16(o + 2, type, true); v.setUint32(o + 4, n, true); v.setUint32(o + 8, value, true) }
  entry(10, 0x8769, 4, 1, 26)
  v.setUint16(26, 1, true)
  entry(28, 0x9003, 2, 20, 44)
  tiff.set(text.subarray(0, 20), 44)
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, tiff.length + 8, ...new TextEncoder().encode('Exif\0\0'), ...tiff, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])
}
/** Positions each second from s = 0, 0.0001 degrees apart, 600 m up and 20 m above home; a CAM and a TRIG message half way each other one. */
function flightLog(o: { gps2?: boolean; pos?: boolean } = {}): string {
  const out = [
    'FMT, 128, 89, FMT, BBnNZ, Type,Length,Name,Format,Columns',
    'FMT, 129, 50, GPS, QBBIHBcLLef, TimeUS,I,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd',
    'FMT, 130, 50, ATT, Qccc, TimeUS,Roll,Pitch,Yaw',
    'FMT, 131, 50, CAM, QIHLLeeeccC, TimeUS,GPSTime,GPSWeek,Lat,Lng,Alt,RelAlt,GPSAlt,Roll,Pitch,Yaw',
    'FMT, 132, 50, TRIG, QIHLLeeeccC, TimeUS,GPSTime,GPSWeek,Lat,Lng,Alt,RelAlt,GPSAlt,Roll,Pitch,Yaw',
    'FMT, 133, 50, POS, QLLff, TimeUS,Lat,Lng,Alt,RelHomeAlt',
    'FMT, 134, 50, RFND, QBfBB, TimeUS,Instance,Dist,Stat,Orient',
    'FMT, 135, 44, FMTU, QBNN, TimeUS,FmtType,UnitIds,MultIds',
    'FMTU, 1, 129, s#-s-S-DUmn, F--C-0BGGB0',
    'GPS, 500000, 0, 1, 99999500, 2300, 3, 9.9, 1, 1, 0, 0',
  ]
  for (let i = 0; i < 10; i++) {
    const t = 1_000_000 * (i + 1)
    out.push(`ATT, ${t - 10}, ${i}, -2, 90`)
    out.push(`RFND, ${t - 9}, 0, 21.5, 4, 25`, `RFND, ${t - 8}, 1, 3, 4, 0`)
    if (o.pos !== false) out.push(`POS, ${t - 7}, ${LAT}, 149, 600, 20`)
    out.push(`GPS, ${t}, 0, 4, ${TOW + i * 1000}, ${WEEK}, 12, 0.8, ${(LAT + i * 1e-4).toFixed(7)}, 149.1, 600, 10`)
    if (o.gps2) out.push(`GPS, ${t + 1}, 1, 4, ${TOW + i * 1000}, ${WEEK}, 12, 0.8, ${(LAT + i * 1e-4).toFixed(7)}, 149.2, 605, 10`)
    if (i % 2) for (const type of ['CAM', 'TRIG']) out.push(`${type}, ${t + 500_000}, ${TOW + i * 1000 + 500}, ${WEEK}, ${(LAT + (i + 0.5) * 1e-4).toFixed(7)}, 149.1, 601, 21, 603, 1, 2, 90`)
  }
  return out.join('\r\n') + '\r\n'
}
async function flight(o: { ahead?: number; photos?: number; log?: string } = {}) {
  const folder = join(tempDir(), 'photos of the flight')
  await mkdir(folder, { recursive: true })
  const log = put(join(folder, 'flight.log'), o.log ?? flightLog())
  for (let i = 0; i < (o.photos ?? 5); i++) put(join(folder, `IMG_${i + 1}.JPG`), photo(at(2 * i + 1.5) + (o.ahead ?? 0) * 1000))
  put(join(folder, '._IMG_1.JPG'), 'what macOS leaves')
  return { folder, log }
}
const opened: string[] = []
const handlers = geotagHandlers({ elevation: { altitude: () => Promise.resolve(null) }, open: (p) => { opened.push(p); return Promise.resolve() } })
function run() {
  const lines: string[] = []
  const abort = new AbortController()
  return { lines, abort, ctx: { signal: abort.signal, progress: (g: GeotagProgress) => { lines.push(...(g.lines ?? [])) } } as never }
}
const base = { by: 'cam' as const, offset: 0, camPositions: false, dropStart: 0, dropEnd: 0, minShutter: 0.3, shutterLag: 0, secondGps: false, altitude: { gps: false, amsl: true, home: 0 }, camera: { along: 90, across: 90, turned: 0 } }

test('photos matched by the camera messages get its positions, the files TP writes, and copies with them', async () => {
  const f = await flight()
  const { ctx, lines } = run()
  const r = await handlers['geotag.match']({ ...base, ...f }, ctx)
  expect(r.path).toHaveLength(10)
  expect(r.marks).toHaveLength(5)
  expect(r.photos!.map((p) => [p.name, Number(p.lat.toFixed(6)), p.alt])).toEqual([1.5, 3.5, 5.5, 7.5, 9.5].map((x, i) => [`IMG_${i + 1}.JPG`, Number((LAT + x * 1e-4).toFixed(6)), 600]))
  // 90 by 90 degrees, 21 m above home: 42 by 42 m
  const [a, b] = r.photos![0]!.footprint as [{ lat: number; lng: number }, { lat: number; lng: number }]
  expect(Math.hypot((a.lat - b.lat) * 111_195, (a.lng - b.lng) * 111_195 * Math.cos((LAT * Math.PI) / 180))).toBeCloseTo(42, 0)
  expect(lines.at(-1)).toMatch(/^5 of 5 photos matched/)
  expect(readdirSync(f.folder).filter((n) => /location/.test(n)).sort()).toEqual(['location.csv', 'location.geo', 'location.gpx', 'location.jxl', 'location.kml', 'location.tel', 'location.txt', 'loglocation.csv'])
  expect(readFileSync(join(f.folder, 'location.csv'), 'utf8').split('\r\n')[0]).toBe(`IMG_1.JPG,${Number((LAT + 1.5e-4).toFixed(7))},149.1,600,90,2,1`)

  const before = readFileSync(join(f.folder, 'IMG_1.JPG'))
  put(join(f.folder, 'geotagged', 'IMG_9.JPG'), 'someone else’s')
  put(join(f.folder, 'geotagged', 'IMG_2.JPG'), 'of an earlier run')
  const done = await handlers['geotag.tag']({ folder: f.folder, photos: r.photos!.slice(0, 1) }, run().ctx)
  expect(done).toMatchObject({ tagged: 1, failed: 0, cancelled: false })
  expect(readdirSync(done.folder).sort()).toEqual(['IMG_1.JPG', 'IMG_9.JPG'])
  const gps = readPhoto(readFileSync(join(done.folder, 'IMG_1.JPG'))).gps!
  expect(gps.lat).toBeCloseTo(LAT + 1.5e-4, 7)
  expect(gps.alt).toBeCloseTo(600, 2)
  expect(readFileSync(join(f.folder, 'IMG_1.JPG'))).toEqual(before)

  await handlers['geotag.openKml']({ folder: f.folder }, run().ctx)
  expect(opened).toEqual([join(f.folder, 'location.kml')])
})
test('the altitudes: the GPS’s, above sea level, or above home over a height', async () => {
  const f = await flight()
  const alt = async (altitude: { gps: boolean; amsl: boolean; home: number }, by: 'cam' | 'trig' | 'time' = 'cam') => (await handlers['geotag.match']({ ...base, ...f, by, altitude }, run().ctx)).photos![0]!.alt
  expect(await alt({ gps: true, amsl: true, home: 0 })).toBe(603)
  expect(await alt({ gps: false, amsl: false, home: 100 })).toBe(121)
  expect(await alt({ gps: false, amsl: true, home: 100 }, 'trig')).toBe(601)
  expect(await alt({ gps: false, amsl: false, home: 100 }, 'time')).toBe(120)
})
test('by time, with the offset it estimated and then remembers', async () => {
  const f = await flight({ ahead: 36_000 })
  const { ctx, lines } = run()
  expect(await handlers['geotag.estimate'](f, ctx)).toEqual({ offset: 35_999.5 })
  expect(lines.some((l) => l.startsWith('1 Picture IMG_1 with DateTime: '))).toBe(true)
  const r = await handlers['geotag.match']({ ...base, ...f, by: 'time', offset: 36_000 }, run().ctx)
  expect(r.photos).toHaveLength(5)
  expect(await handlers['geotag.folder']({ folder: f.folder }, run().ctx)).toEqual({ photos: 5, offset: 36_000 })
  const off = run()
  expect((await handlers['geotag.match']({ ...base, ...f, by: 'time', offset: 0 }, off.ctx)).photos).toBeNull()
  expect(off.lines.at(-1)).toBe('No photo was matched with the log.')
})
test('one photo too few is refused by triggers until one is skipped, and a cancelled match writes nothing', async () => {
  const f = await flight({ photos: 4 })
  const r = run()
  expect((await handlers['geotag.match']({ ...base, ...f, by: 'trig' }, r.ctx)).photos).toBeNull()
  expect(r.lines).toContain('TRIG Msgs and Files discrepancy. Check it! files: 4 vs TRIG msg: 5')
  const stopped = run()
  stopped.abort.abort(new Error('Cancelled'))
  await expect(async () => handlers['geotag.match']({ ...base, ...f }, stopped.ctx)).rejects.toThrow()
  expect(existsSync(join(f.folder, 'location.csv'))).toBe(false)
  expect((await handlers['geotag.match']({ ...base, ...f, by: 'trig', dropStart: 1 }, run().ctx)).photos).toHaveLength(4)
})
test('it tags only photos of the folder, and says which failed', async () => {
  const f = await flight()
  const p = { path: join(f.folder, 'IMG_1.JPG'), lat: 1, lng: 2, alt: 3 }
  await expect(async () => handlers['geotag.tag']({ folder: f.folder, photos: [{ ...p, path: join(f.folder, '..', 'IMG_1.JPG') }] }, run().ctx)).rejects.toThrow('is not a photo of')
  writeFileSync(join(f.folder, 'IMG_2.JPG'), 'no photo')
  const r = run()
  expect(await handlers['geotag.tag']({ folder: f.folder, photos: [p, { ...p, path: join(f.folder, 'IMG_2.JPG') }] }, r.ctx)).toMatchObject({ tagged: 1, failed: 1 })
  expect(r.lines[1]).toMatch(/^Photo IMG_2\.JPG NOT tagged: /)
})
test('the log: no position before there is a fix, the second GPS, the first rangefinder, and heights above home from POS', async () => {
  const read = async (text: string, second = false) => readFlight(put(join(tempDir(), 'a.log'), text), second, new AbortController().signal, () => undefined)
  const one = (await read(flightLog())).positions
  expect(one).toHaveLength(10)
  expect(one[3]).toMatchObject({ time: at(3), lng: 149.1, altAmsl: 600, gpsAlt: 600, relAlt: 20, sAlt: 21.5, roll: 3, pitch: -2, yaw: 90 })
  expect((await read(flightLog({ pos: false }))).positions[3]!.relAlt).toBeUndefined()
  const two = (await read(flightLog({ gps2: true }), true)).positions
  expect(two).toHaveLength(10)
  expect(two[0]).toMatchObject({ lng: 149.2, altAmsl: 605 })
})
test('a telemetry log of one vehicle of two', async () => {
  const start = at(0)
  const frames: Buffer[] = []
  const add = <N extends MavMessageName>(ms: number, sysid: number, name: N, data: Partial<MavMessages[N]>) => {
    const stamp = Buffer.alloc(8)
    stamp.writeBigUInt64BE(BigInt(start + ms) * 1000n)
    frames.push(stamp, Buffer.from(encodeV2(name, data, { sysid, compid: 1, seq: (frames.length / 2) & 255 })))
  }
  for (let i = 0; i < 20; i++) {
    add(i * 1000, 1, 'GPS_RAW_INT', { fix_type: i < 5 ? 1 : 3 })
    add(i * 1000 + 1, 1, 'ATTITUDE', { roll: 0, pitch: 0, yaw: Math.PI / 2 })
    for (const sysid of [1, 2]) add(i * 1000 + 2, sysid, 'GLOBAL_POSITION_INT', { lat: -353600000, lon: 1491000000 + sysid, alt: 600_000, relative_alt: 20_000 })
  }
  add(21_000, 1, 'CAMERA_FEEDBACK', { time_usec: BigInt(start + 20_500) * 1000n, lat: -353600000, lng: 1491000000, alt_msl: 601, alt_rel: 21, roll: 1, pitch: 2, yaw: 3 })
  const log = await readFlight(put(join(tempDir(), 'a.tlog'), Buffer.concat(frames)), false, new AbortController().signal, () => undefined)
  expect(log.positions).toHaveLength(15)
  expect(log.positions[0]).toMatchObject({ time: start + 5002, lng: 149.1000001, altAmsl: 600, relAlt: 20 })
  expect(log.positions[0]!.yaw).toBeCloseTo(90, 3)
  expect(log.cam).toMatchObject([{ time: start + 20_500, altAmsl: 601, relAlt: 21, yaw: 3 }])
})
