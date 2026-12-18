/** NMEA 0183: what TP sends of a vehicle (Controls/SerialOutputNMEA.cs), and the one sentence it reads from a GPS. */
export interface NmeaState {
  lat: number
  lng: number
  /** meters above sea level */
  altasl: number
  gpsstatus: number
  satcount: number
  gpshdop: number
  /** degrees; m/s */
  yaw: number
  roll: number
  pitch: number
  groundcourse: number
  groundspeed: number
}
export interface NmeaHome { lat: number; lng: number; alt: number }

/** XOR of everything between $ and *. TP GetChecksum. */
export function checksum(sentence: string): string {
  let sum = 0
  for (const c of sentence.replace(/^\$/, '').split('*', 1)[0]!) sum ^= c.charCodeAt(0)
  return sum.toString(16).toUpperCase().padStart(2, '0')
}
export const sentence = (body: string): string => `${body}*${checksum(body)}\r\n`

/** .NET's "000.00": a number with at least `whole` digits before the point */
export function padded(v: number, whole: number, places: number): string {
  const s = Math.abs(v).toFixed(places)
  const n = s.padStart(whole + (places ? places + 1 : 0), '0')
  return v < 0 && Number(s) !== 0 ? `-${n}` : n
}
/** A float as .NET prints it without a format: 7 digits at most */
const plain = (v: number): string => String(Number(v.toPrecision(7)))

/** 12.5 degrees as 1230.0: degrees and minutes in one number */
const degreesMinutes = (deg: number): number => {
  const a = Math.abs(deg)
  return Math.trunc(a) * 100 + (a - Math.trunc(a)) * 60
}
/** Minutes that round up to 60 are the next degree's 0. */
function coordinate(deg: number, whole: number, places: number): string {
  const v = degreesMinutes(deg)
  const rounded = Number(v.toFixed(places))
  return padded(rounded % 100 >= 60 ? Math.trunc(v / 100) * 100 + 100 : rounded, whole, places)
}
const clock = (t: Date): string => t.toISOString().slice(11, 23).replaceAll(':', '')
const day = (t: Date): string => {
  const [y, m, d] = t.toISOString().slice(0, 10).split('-') as [string, string, string]
  return d + m + y.slice(2)
}

/** One round's sentences. `geoid` is how far sea level is above the ellipsoid there; `home` only in the rounds that tell it (every 20th). */
export function nmeaRound(s: NmeaState, time: Date, geoid: number, home?: NmeaHome): string {
  const ns = s.lat < 0 ? 'S' : 'N'
  const ew = s.lng < 0 ? 'W' : 'E'
  const t = clock(time)
  const at = (places: number, lat = 4, lng = 5) => `${coordinate(s.lat, lat, places)},${ns},${coordinate(s.lng, lng, places)},${ew}`
  const knots = s.groundspeed * 1.943844
  const lines = [
    `$GPGGA,${t},${at(5)},${s.gpsstatus >= 3 ? 1 : 0},${s.satcount},${plain(s.gpshdop)},${plain(s.altasl)},M,${padded(geoid, 1, 1)},M,,`,
    `$GPGLL,${at(2)},${t},A,A`,
    `$GPHDG,${padded(s.yaw, 1, 1)},0,E,0,E`,
    `$GPVTG,${padded(s.groundcourse, 3, 0)},${padded(s.yaw, 3, 0)},${padded(knots, 2, 1)},${padded(s.groundspeed * 3.6, 2, 1)}`,
    `$GPRMC,${t},A,${at(5, 1, 1)},${padded(knots, 1, 1)},${padded(s.groundcourse, 1, 1)},${day(time)},0,E,A`,
  ]
  if (home && home.lat !== 0 && home.lng !== 0) {
    lines.push(`$GPHOM,${t},${coordinate(home.lat, 1, 5)},${home.lat < 0 ? 'S' : 'N'},${coordinate(home.lng, 1, 5)},${home.lng < 0 ? 'W' : 'E'},${plain(home.alt)},M,`)
  }
  lines.push(`$GPRPY,${padded(s.roll, 1, 5)},${padded(s.pitch, 1, 5)},${padded(s.yaw, 1, 5)},`)
  return lines.map(sentence).join('')
}

export interface Fix {
  lat: number
  lng: number
  /** meters above sea level, and above the ellipsoid when the receiver says how far apart they are */
  alt: number
  altEllipsoid?: number | undefined
  /** 1 GPS, 2 differential, 4 RTK fixed, 5 float */
  quality: number
  satellites: number
  hdop: number
}
export type GgaRead = { fix: Fix } | { fix: undefined; why: 'not GGA' | 'bad checksum' | 'no fix' | 'bad' }
const why = (w: 'not GGA' | 'bad checksum' | 'no fix' | 'bad'): GgaRead => ({ fix: undefined, why: w })

/** A position from a GGA line. TP FollowMe, MovingBase and the Remote ID plugin take $GPGGA and $GNGGA; any talker is as good. */
export function readGga(line: string): GgaRead {
  const text = line.trim()
  if (!/^\$..GGA,/.test(text)) return why('not GGA')
  const star = text.lastIndexOf('*')
  if (star < 0 || text.slice(star + 1).toUpperCase() !== checksum(text)) return why('bad checksum')
  const f = text.slice(0, star).split(',')
  if (!f[6] || f[6] === '0') return why('no fix')
  const degrees = (v: string | undefined, side: string | undefined, negative: string) => {
    const n = v ? Number(v) : NaN
    return (Math.trunc(n / 100) + (n % 100) / 60) * (side === negative ? -1 : 1)
  }
  const lat = degrees(f[2], f[3], 'S'), lng = degrees(f[4], f[5], 'W')
  const alt = f[9] ? Number(f[9]) : NaN
  if (![lat, lng, alt].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return why('bad')
  return { fix: { lat, lng, alt, altEllipsoid: f[11] ? alt + Number(f[11]) : undefined, quality: Number(f[6]), satellites: Number(f[7]) || 0, hdop: Number(f[8]) || 0 } }
}

/** Bytes to lines. A source that never ends one (a wrong baud rate) is not kept. */
export class LineReader {
  #text = ''
  push(data: Uint8Array): string[] {
    for (const b of data) this.#text += String.fromCharCode(b)
    const lines = this.#text.split('\n')
    this.#text = (lines.pop() ?? '').slice(-1024)
    return lines.map((l) => l.replace(/\r$/, '')).filter((l) => l !== '')
  }
}

/** TP's list of rates: "0.1hz" to "10hz", as milliseconds between two. */
export const RATES = ['0.1hz', '0.2hz', '0.5hz', '1hz', '2hz', '5hz', '10hz'] as const
export const rateMs = (rate: string): number => {
  const hz = Number.parseFloat(rate)
  return hz > 0 ? Math.round(1000 / hz) : 1000
}
/** LinkWindow's words for them */
export function rateText(rate: string): string {
  const hz = Number.parseFloat(rate)
  return hz === 1 ? 'Once a second' : hz === 2 ? 'Twice a second' : hz > 1 ? `${hz} times a second` : `Every ${Math.round(1 / hz)} seconds`
}
