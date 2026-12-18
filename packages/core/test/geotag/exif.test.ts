import { expect, test } from 'vitest'
import { parseExifTime, readPhoto, tagPhoto } from '../../src/geotag/exif.ts'

/** A little TIFF: a list of tags, the EXIF one with the time, its fraction and the focal length. */
function tiff(little: boolean, gps = false): Uint8Array {
  const b = new Uint8Array(200)
  const v = new DataView(b.buffer)
  const u16 = (at: number, n: number) => v.setUint16(at, n, little)
  const u32 = (at: number, n: number) => v.setUint32(at, n, little)
  const entry = (at: number, tag: number, type: number, count: number, value: number) => { u16(at, tag); u16(at + 2, type); u32(at + 4, count); u32(at + 8, value) }
  b.set(little ? [0x49, 0x49] : [0x4d, 0x4d])
  u16(2, 42)
  u32(4, 8)
  u16(8, gps ? 2 : 1)
  entry(10, 0x8769, 4, 1, 60)
  if (gps) entry(22, 0x8825, 4, 1, 190)
  u16(60, 3)
  entry(62, 0x9003, 2, 20, 110)
  entry(74, 0x920a, 5, 1, 140)
  entry(86, 0x9291, 2, 3, 0)
  b.set([0x35, 0x30, 0], 94)
  b.set(new TextEncoder().encode('2024:05:06 07:08:09\0'), 110)
  u32(140, 160)
  u32(144, 10)
  return b
}
const jpeg = (exif: Uint8Array | undefined) => {
  const jfif = [0xff, 0xe0, 0, 4, 1, 2]
  const size = exif ? exif.length + 8 : 0
  const app1 = exif ? [0xff, 0xe1, size >> 8, size & 255, ...new TextEncoder().encode('Exif\0\0'), ...exif] : []
  return new Uint8Array([0xff, 0xd8, ...jfif, ...app1, 0xff, 0xc0, 0, 8, 8, 0x0b, 0xb8, 0x0f, 0xa0, 3, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])
}
const place = { lat: -35.3632611, lng: 149.1652301, alt: 587.123 }

test('the time, the lens and the size are read in either byte order', () => {
  for (const little of [true, false]) {
    expect(readPhoto(jpeg(tiff(little)))).toEqual({ time: Date.UTC(2024, 4, 6, 7, 8, 9, 500), focalLength: 16, width: 4000, height: 3000, gps: undefined })
    expect(readPhoto(tiff(little)).focalLength).toBe(16)
  }
  expect(readPhoto(jpeg(undefined))).toMatchObject({ time: undefined, width: 4000 })
  expect(readPhoto(new Uint8Array([1, 2, 3])).time).toBeUndefined()
  expect(parseExifTime('0000:00:00 00:00:00')).toBeUndefined()
})
test('a tagged copy has the place, keeps the rest, and can be tagged again', () => {
  for (const photo of [jpeg(tiff(true)), jpeg(tiff(false)), jpeg(tiff(true, true)), jpeg(undefined), tiff(true), tiff(false)]) {
    const once = tagPhoto(photo, place)
    const back = readPhoto(once)
    expect(back.gps!.lat).toBeCloseTo(place.lat, 8)
    expect(back.gps!.lng).toBeCloseTo(place.lng, 8)
    expect(back.gps!.alt).toBeCloseTo(place.alt, 3)
    expect({ ...back, gps: undefined }).toEqual({ ...readPhoto(photo), gps: undefined })
    if (photo[0] === 0xff) expect([...once.slice(-19)]).toEqual([...photo.slice(-19)])
    expect(readPhoto(tagPhoto(once, { lat: 1, lng: -2, alt: -3 })).gps).toEqual({ lat: 1, lng: -2, alt: -3 })
  }
})
test('a minute of arc short of nothing isn’t written as sixty seconds', () => {
  const back = readPhoto(tagPhoto(jpeg(undefined), { lat: 0.99999999999, lng: 10, alt: 0 })).gps!
  expect(back.lat).toBeCloseTo(1, 9)
})
