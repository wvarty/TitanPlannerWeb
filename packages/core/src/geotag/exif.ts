/**
 * What is needed of a photo's EXIF, and a copy of the photo with other GPS tags. Exif 2.32 (CIPA DC-008) 4.5 and 4.6, TIFF 6.0.
 * TP GeoRef/JSONPhotoData.cs and ExifLibrary, Grid/GridUI.cs TXT_... "Read from Photo".
 */
export interface PhotoInfo {
  /** As the camera's clock had it, read as UTC; ms */
  time: number | undefined
  /** mm */
  focalLength: number | undefined
  width: number | undefined
  height: number | undefined
  gps: { lat: number; lng: number; alt: number | undefined } | undefined
}
interface Field { tag: number; type: number; count: number; /** of its value, from the start of the TIFF */ at: number; entry: number }
const SIZES: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 }
const EXIF_IFD = 0x8769
const GPS_IFD = 0x8825
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const ascii = (b: Uint8Array, from: number, count: number) => String.fromCharCode(...b.subarray(from, from + count)).replace(/\0.*$/s, '').trim()

class Tiff {
  readonly view: DataView
  readonly little: boolean
  readonly bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = viewOf(bytes)
    const order = bytes.length >= 8 ? ascii(bytes, 0, 2) : ''
    this.little = order === 'II'
    if ((!this.little && order !== 'MM') || this.u16(2) !== 42) throw new Error('The photo has no readable EXIF')
  }
  u16(at: number): number { return this.view.getUint16(at, this.little) }
  u32(at: number): number { return this.view.getUint32(at, this.little) }
  ifd(at: number): { fields: Map<number, Field>; end: number; next: number } {
    const fields = new Map<number, Field>()
    if (at < 8 || at + 2 > this.bytes.length) return { fields, end: at, next: 0 }
    const count = this.u16(at)
    const end = at + 2 + count * 12
    if (end + 4 > this.bytes.length) return { fields, end, next: 0 }
    for (let entry = at + 2; entry < end; entry += 12) {
      const [tag, type, n] = [this.u16(entry), this.u16(entry + 2), this.u32(entry + 4)]
      const size = (SIZES[type] ?? 1) * n
      const where = size <= 4 ? entry + 8 : this.u32(entry + 8)
      if (where + size <= this.bytes.length) fields.set(tag, { tag, type, count: n, at: where, entry })
    }
    return { fields, end, next: this.u32(end) }
  }
  number(f: Field | undefined, i = 0): number | undefined {
    if (!f || i >= f.count) return undefined
    const at = f.at + i * (SIZES[f.type] ?? 1)
    switch (f.type) {
      case 1: case 7: return this.bytes[at]
      case 3: return this.u16(at)
      case 4: return this.u32(at)
      case 9: return this.view.getInt32(at, this.little)
      case 5: case 10: {
        const [a, b] = f.type === 5 ? [this.u32(at), this.u32(at + 4)] : [this.view.getInt32(at, this.little), this.view.getInt32(at + 4, this.little)]
        return b === 0 ? undefined : a / b
      }
      default: return undefined
    }
  }
  text(f: Field | undefined): string | undefined { return f?.type === 2 ? ascii(this.bytes, f.at, f.count) : undefined }
}

export const isJpeg = (b: Uint8Array): boolean => b[0] === 0xff && b[1] === 0xd8
/** A JPEG's parts up to its picture: marker, where the part starts with its FF, where its data does and where it ends. */
function segments(b: Uint8Array): { marker: number; start: number; data: number; end: number }[] {
  const out: { marker: number; start: number; data: number; end: number }[] = []
  for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
    const marker = b[at + 1]!
    if (marker === 0xff) {
      at++
      continue
    }
    if (marker === 0xda || marker === 0xd9) break
    const end = at + 2 + ((b[at + 2]! << 8) | b[at + 3]!)
    if (end > b.length) break
    out.push({ marker, start: at, data: at + 4, end })
    at = end
  }
  return out
}
const isExif = (b: Uint8Array, s: { marker: number; data: number }) => s.marker === 0xe1 && ascii(b, s.data, 4) === 'Exif' && b[s.data + 4] === 0

/** "2024:05:06 07:08:09" */
export function parseExifTime(text: string | undefined, fraction = ''): number | undefined {
  const m = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(text ?? '')
  if (!m) return undefined
  const [, y, mo, d, h, mi, s] = m.map(Number) as [number, number, number, number, number, number, number]
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined
  return Date.UTC(y, mo - 1, d, h, mi, s) + (/^\d+/.test(fraction) ? Math.round(Number(`0.${/^\d+/.exec(fraction)![0]}`) * 1000) : 0)
}
/** A JPEG's or a TIFF's, from its start: 256 KB are enough of a JPEG. Undefined values where the file doesn't say. */
export function readPhoto(b: Uint8Array): PhotoInfo {
  const info: PhotoInfo = { time: undefined, focalLength: undefined, width: undefined, height: undefined, gps: undefined }
  let tiffBytes: Uint8Array | undefined = b
  if (isJpeg(b)) {
    tiffBytes = undefined
    for (const s of segments(b)) {
      if (isExif(b, s)) tiffBytes ??= b.subarray(s.data + 6, s.end)
      // the frame's header, SOF0 to SOF15 without DHT, JPG and DAC
      if (s.marker >= 0xc0 && s.marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(s.marker)) {
        info.height = (b[s.data + 1]! << 8) | b[s.data + 2]!
        info.width = (b[s.data + 3]! << 8) | b[s.data + 4]!
      }
    }
  }
  if (!tiffBytes) return info
  let tiff: Tiff
  try {
    tiff = new Tiff(tiffBytes)
  } catch {
    return info
  }
  const main = tiff.ifd(tiff.u32(4)).fields
  const exif = tiff.ifd(tiff.number(main.get(EXIF_IFD)) ?? 0).fields
  info.time = parseExifTime(tiff.text(exif.get(0x9003)), tiff.text(exif.get(0x9291))) ?? parseExifTime(tiff.text(exif.get(0x9004)), tiff.text(exif.get(0x9292))) ?? parseExifTime(tiff.text(main.get(0x0132)), tiff.text(exif.get(0x9290)))
  info.focalLength = tiff.number(exif.get(0x920a))
  info.width ??= tiff.number(exif.get(0xa002)) ?? tiff.number(main.get(0x0100))
  info.height ??= tiff.number(exif.get(0xa003)) ?? tiff.number(main.get(0x0101))
  const gps = tiff.ifd(tiff.number(main.get(GPS_IFD)) ?? 0).fields
  const angle = (tag: number, below: string) => {
    const [d, m, s] = [0, 1, 2].map((i) => tiff.number(gps.get(tag), i))
    if (d === undefined) return undefined
    const v = d + (m ?? 0) / 60 + (s ?? 0) / 3600
    return tiff.text(gps.get(tag - 1)) === below ? -v : v
  }
  const [lat, lng] = [angle(2, 'S'), angle(4, 'W')]
  const alt = tiff.number(gps.get(6))
  if (lat !== undefined && lng !== undefined) info.gps = { lat, lng, alt: alt === undefined ? undefined : tiff.number(gps.get(5)) === 1 ? -alt : alt }
  return info
}

/** The GPS tags TP writes: version, latitude, longitude and altitude. */
function gpsIfd(at: number, little: boolean, p: { lat: number; lng: number; alt: number }): Uint8Array {
  const COUNT = 7
  const out = new Uint8Array(2 + COUNT * 12 + 4 + 24 + 24 + 8)
  const v = viewOf(out)
  let data = 2 + COUNT * 12 + 4
  v.setUint16(0, COUNT, little)
  let entry = 2
  const add = (tag: number, type: number, count: number) => {
    v.setUint16(entry, tag, little)
    v.setUint16(entry + 2, type, little)
    v.setUint32(entry + 4, count, little)
    entry += 12
    return entry - 4
  }
  const letters = (tag: number, s: string) => out.set([s.charCodeAt(0), 0], add(tag, 2, 2))
  const rationals = (tag: number, values: [number, number][]) => {
    v.setUint32(add(tag, 5, values.length), at + data, little)
    for (const [a, b] of values) {
      v.setUint32(data, a, little)
      v.setUint32(data + 4, b, little)
      data += 8
    }
  }
  // to a ten-millionth of a second of arc, which 32 bits hold; in whole numbers, so that 59.99999999 doesn't come out as 60
  const PER = 1e7
  const angle = (degrees: number): [number, number][] => {
    const all = Math.round(Math.abs(degrees) * 3600 * PER)
    return [[Math.floor(all / (3600 * PER)), 1], [Math.floor(all / (60 * PER)) % 60, 1], [all % (60 * PER), PER]]
  }
  out.set([2, 3, 0, 0], add(0, 1, 4))
  letters(1, p.lat < 0 ? 'S' : 'N')
  rationals(2, angle(p.lat))
  letters(3, p.lng < 0 ? 'W' : 'E')
  rationals(4, angle(p.lng))
  out[add(5, 1, 1)] = p.alt < 0 ? 1 : 0
  rationals(6, [[Math.round(Math.abs(p.alt) * 1000), 1000]])
  return out
}
/**
 * The TIFF with other GPS tags. Everything there keeps its place, as a camera's own notes point into it by offsets: the new
 * tags go to the end, and where the first list has no room for one pointing to them, a copy of that list does too.
 */
function withGps(old: Uint8Array, p: { lat: number; lng: number; alt: number }): Uint8Array {
  const tiff = new Tiff(old)
  const { little } = tiff
  const start = tiff.u32(4)
  const { fields, next } = tiff.ifd(start)
  const even = old.length + (old.length % 2)
  const there = fields.get(GPS_IFD)
  const gps = gpsIfd(even, little, p)
  if (there) {
    const out = new Uint8Array(even + gps.length)
    out.set(old)
    out.set(gps, even)
    viewOf(out).setUint32(there.entry + 8, even, little)
    return out
  }
  const count = tiff.u16(start)
  const list = even + gps.length
  const out = new Uint8Array(list + 2 + (count + 1) * 12 + 4)
  out.set(old)
  out.set(gps, even)
  const v = viewOf(out)
  v.setUint16(list, count + 1, little)
  const entries = Array.from({ length: count }, (_, i) => old.subarray(start + 2 + i * 12, start + 14 + i * 12))
  const mine = new Uint8Array(12)
  const m = viewOf(mine)
  m.setUint16(0, GPS_IFD, little)
  m.setUint16(2, 4, little)
  m.setUint32(4, 1, little)
  m.setUint32(8, even, little)
  // in the order of their tags
  ;[...entries, mine].toSorted((a, b) => viewOf(a).getUint16(0, little) - viewOf(b).getUint16(0, little)).forEach((e, i) => out.set(e, list + 2 + i * 12))
  v.setUint32(list + 2 + (count + 1) * 12, next, little)
  v.setUint32(4, list, little)
  return out
}
const join = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
/** A copy of a JPEG or a TIFF with where it was taken. */
export function tagPhoto(b: Uint8Array, p: { lat: number; lng: number; alt: number }): Uint8Array<ArrayBuffer> {
  if (!isJpeg(b)) return join([withGps(b, p)])
  const parts = segments(b)
  const exif = parts.find((s) => isExif(b, s))
  const empty = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  const tiff = withGps(exif ? b.subarray(exif.data + 6, exif.end) : empty, p)
  const size = tiff.length + 8
  if (size > 0xffff) throw new Error('its EXIF has no room for the position')
  const head = new Uint8Array([0xff, 0xe1, size >> 8, size & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0])
  // a JFIF header stays first
  const at = exif?.start ?? (parts[0]?.marker === 0xe0 ? parts[0].end : 2)
  return join([b.subarray(0, at), head, tiff, b.subarray(exif?.end ?? at)])
}
