/** What a receiver's port sends, told apart by itself: BaseStation lines (SBS), Beast frames, or AVR lines. TP adsb.cs ReadMessage(Stream). */
import { icao, type PlaneUpdate } from './plane.ts'
import { ModeS } from './mode-s.ts'

const ESCAPE = 0x1a
/** The bytes after the 6 of time and the 1 of signal, by type */
const beast: Record<number, number> = { 0x31: 2, 0x32: 7, 0x33: 14 }
const num = (s: string | undefined): number | undefined => (s !== undefined && s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : undefined)

/** A BaseStation line: http://woodair.net/sbs/article/barebones42_socket_data.htm */
export function readSbs(line: string, now: number): PlaneUpdate | undefined {
  const f = line.split(',')
  if (f[0] !== 'MSG' || !f[4] || !/^[0-9a-f]{1,6}$/i.test(f[4].trim())) return undefined
  const id = icao(f[4])
  if (f[1] === '3') {
    const lat = num(f[14]), lng = num(f[15])
    if (lat === undefined || lng === undefined || (lat === 0 && lng === 0)) return undefined
    // an H after it says it is a height, not a pressure altitude
    const feet = num(f[11]?.replace(/H$/i, '')), squawk = num(f[17])
    return { id, lat, lng, ...(feet === undefined ? {} : { alt: feet * 0.3048 }), ...(squawk === undefined ? {} : { squawk }), onGround: /^-?1$/.test(f[21]?.trim() ?? ''), positionTime: now }
  }
  if (f[1] === '4') {
    const speed = num(f[12]), heading = num(f[13]), rate = num(f[16])
    return { id, ...(speed === undefined ? {} : { speed: speed * 0.51444 }), ...(heading === undefined ? {} : { heading, trackKnown: true }), ...(rate === undefined ? {} : { verticalSpeed: (rate * 0.3048) / 60 }) }
  }
  return (f[1] === '1' || f[1] === '5' || f[1] === '6') && f[10]?.trim() ? { id, callsign: f[10].trim() } : undefined
}

export class AdsbStream {
  readonly #modeS = new ModeS()
  #buffer = new Uint8Array(0)

  push(data: Uint8Array, now: number): PlaneUpdate[] {
    const all = new Uint8Array(this.#buffer.length + data.length)
    all.set(this.#buffer)
    all.set(data, this.#buffer.length)
    const out: PlaneUpdate[] = []
    let at = 0
    while (at < all.length) {
      const end = all[at] === ESCAPE ? this.#beast(all, at, now, out) : this.#text(all, at, now, out)
      if (end === undefined) break
      at = end
    }
    this.#buffer = all.slice(at)
    return out
  }

  /** Where the next message begins; undefined when this one isn't all there yet. */
  #beast(all: Uint8Array, start: number, now: number, out: PlaneUpdate[]): number | undefined {
    if (start + 1 >= all.length) return undefined
    const size = beast[all[start + 1]!]
    if (size === undefined) return start + 1 + (all[start + 1] === ESCAPE ? 1 : 0)
    const body: number[] = []
    let i = start + 2
    while (body.length < 7 + size) {
      if (i >= all.length) return undefined
      if (all[i] === ESCAPE) {
        // one in the data is sent twice; alone it begins the next message, and this one was cut short
        if (i + 1 >= all.length) return undefined
        if (all[i + 1] !== ESCAPE) return i
        i++
      }
      body.push(all[i++]!)
    }
    if (size === 14) this.#squitter(Uint8Array.from(body.slice(7)), now, out)
    return i
  }

  #text(all: Uint8Array, start: number, now: number, out: PlaneUpdate[]): number | undefined {
    let end = start
    while (end < all.length && all[end] !== 10 && all[end] !== ESCAPE) end++
    // neither a line nor a frame in so many bytes: not a receiver
    if (end === all.length) return end - start > 1024 ? end : undefined
    const line = String.fromCharCode(...all.subarray(start, end)).trim()
    const avr = /^[*@]([0-9a-f]+);$/i.exec(line)
    if (avr) {
      // "@" has 6 bytes of time first
      const hex = line[0] === '@' ? avr[1]!.slice(12) : avr[1]!
      if (hex.length === 28) this.#squitter(Uint8Array.from(hex.match(/../g)!, (h) => Number.parseInt(h, 16)), now, out)
    } else {
      const plane = readSbs(line, now)
      if (plane) out.push(plane)
    }
    return all[end] === 10 ? end + 1 : end
  }

  #squitter(data: Uint8Array, now: number, out: PlaneUpdate[]): void {
    const plane = this.#modeS.read(data, now)
    if (plane) out.push(plane)
  }
}
