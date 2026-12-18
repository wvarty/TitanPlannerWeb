/** The NTRIP client's side of a conversation, without its socket. TP ExtLibs/Comms/CommsNTRIP.cs; the answers as RTCM 10410.1 has them. */
import { toBase64 } from '../firmware/bytes.ts'
import type { LatLngAlt } from './rtcm3.ts'

export interface NtripTarget { host: string; port: number; tls: boolean; path: string; user?: string; password?: string }

const enc = new TextEncoder(), dec = new TextDecoder('latin1')
/** TP PercentEncode, of UTF-8 */
const encodePath = (s: string) => [...enc.encode(s)].map((b) => (/[0-9A-Za-z\-._~@/:]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `%${b.toString(16).toUpperCase().padStart(2, '0')}`)).join('')

/**
 * "http://user:password@host:port/mount". The user name and password stand as they are, @, / and : in them too. Without
 * http it is ntrip, on its own port, 2101.
 */
export function parseNtripUrl(text: string): NtripTarget {
  const m = /^\s*(?:(https?|ntrip):\/\/)?(.*?)\s*$/i.exec(text)!
  const scheme = m[1]?.toLowerCase() ?? 'ntrip'
  const at = m[2]!.lastIndexOf('@')
  const who = at >= 0 ? m[2]!.slice(0, at) : undefined
  const where = /^(\[[^\]]+\]|[^/:[\]\s]+)(?::(\d{1,5}))?(?:\/(.*))?$/.exec(m[2]!.slice(at + 1))
  const port = Number(where?.[2] ?? { http: 80, https: 443, ntrip: 2101 }[scheme])
  if (!where || port < 1 || port > 65535) throw new Error('Enter the address of the NTRIP service as http://user:password@host:port/mount.')
  const colon = who?.indexOf(':') ?? -1
  return {
    host: where[1]!.replace(/^\[|\]$/g, ''), port, tls: scheme === 'https' || port === 443, path: `/${encodePath(where[3] ?? '')}`,
    ...(who !== undefined && { user: colon < 0 ? who : who.slice(0, colon), password: colon < 0 ? '' : who.slice(colon + 1) }),
  }
}
export function ntripRequest(t: NtripTarget, v1: boolean): string {
  const auth = t.user === undefined ? '' : `Authorization: Basic ${toBase64(enc.encode(`${t.user}:${t.password ?? ''}`))}\r\n`
  const agent = 'User-Agent: NTRIP TitanPlanner/1.0\r\n'
  const host = t.host.includes(':') ? `[${t.host}]` : t.host
  return v1 ? `GET ${t.path} HTTP/1.0\r\n${agent}${auth}Connection: close\r\n\r\n`
    : `GET ${t.path} HTTP/1.1\r\nHost: ${host}:${t.port}\r\nNtrip-Version: Ntrip/2.0\r\n${agent}${auth}Connection: close\r\n\r\n`
}

/** The service said no. */
export class NtripRefused extends Error {
  /** asking again won't help: the user name or password is wrong */
  readonly final: boolean
  constructor(message: string, final = false) {
    super(message)
    this.name = 'NtripRefused'
    this.final = final
  }
}
const MAX_TABLE = 1 << 20

/**
 * Reads the answer, then gives the stream's own bytes: what follows the header, without the sizes a version 2 service puts
 * between its chunks. Throws NtripRefused for anything but a stream.
 */
export class NtripResponse {
  #target: NtripTarget
  #state: 'status' | 'icy' | 'headers' | 'table' | 'data' | 'size' | 'chunk' | 'after' | 'end' = 'status'
  #b: Uint8Array = new Uint8Array()
  #left = 0
  constructor(target: NtripTarget) {
    this.#target = target
  }
  /** the stream has begun */
  get open(): boolean {
    return !['status', 'headers', 'table'].includes(this.#state)
  }
  /** the service said that was all */
  get ended(): boolean {
    return this.#state === 'end'
  }

  push(data: Uint8Array): Uint8Array {
    const all = new Uint8Array(this.#b.length + data.length)
    all.set(this.#b)
    all.set(data, this.#b.length)
    this.#b = all
    const out: Uint8Array[] = []
    while (this.#step(out));
    const size = out.reduce((n, o) => n + o.length, 0)
    const joined = new Uint8Array(size)
    let at = 0
    for (const o of out) {
      joined.set(o, at)
      at += o.length
    }
    return joined
  }
  /** The connection ended: a source table has no other end in version 1. */
  close(): void {
    if (this.#state === 'table') this.#refuseMount(dec.decode(this.#b))
  }

  #line(max = 8192): string | undefined {
    const i = this.#b.indexOf(10)
    if (i < 0) {
      if (this.#b.length > max) throw new NtripRefused(`${this.#target.host} didn't answer as an NTRIP service does.`)
      return undefined
    }
    const line = dec.decode(this.#b.subarray(0, i)).replace(/\r$/, '')
    this.#b = this.#b.subarray(i + 1)
    return line
  }
  #headers: Record<string, string> = {}
  #step(out: Uint8Array[]): boolean {
    switch (this.#state) {
      case 'status': {
        const line = this.#line()
        if (line === undefined) return false
        if (/^SOURCETABLE\s+200\b/i.test(line)) this.#state = 'table'
        else if (/^ICY\s+200\b/i.test(line)) this.#state = 'icy'
        else if (/^HTTP\/\d\.\d\s+200\b/i.test(line)) this.#state = 'headers'
        else this.#refuse(line)
        return true
      }
      case 'icy': {
        // the stream begins after this line, but some services have an empty line or headers first
        const b = this.#b
        if (b.length === 0) return false
        const i = b.indexOf(10)
        const text = dec.decode(i < 0 ? b.subarray(0, 200) : b.subarray(0, i + 1))
        if (i < 0 && b.length < 200 && /^[\r\x20-\x7e]*$/.test(text)) return false
        if (i >= 0 && /^(\r?\n|[\w-]+: ?[\x20-\x7e]*\r?\n)$/.test(text)) {
          this.#b = b.subarray(i + 1)
          if (!/^\r?\n$/.test(text)) return true
        }
        this.#state = 'data'
        return true
      }
      case 'headers': {
        const line = this.#line()
        if (line === undefined) return false
        const colon = line.indexOf(':')
        if (colon > 0) this.#headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim().toLowerCase()
        if (line === '') this.#state = this.#headers['content-type']?.startsWith('gnss/sourcetable') ? 'table' : this.#headers['transfer-encoding']?.includes('chunked') ? 'size' : 'data'
        return true
      }
      case 'table': {
        const text = dec.decode(this.#b)
        if (text.includes('ENDSOURCETABLE') || this.#b.length > MAX_TABLE) this.#refuseMount(text)
        return false
      }
      case 'data':
        out.push(this.#b)
        this.#b = new Uint8Array()
        return false
      case 'size': {
        const line = this.#line()
        if (line === undefined) return false
        this.#left = parseInt(line, 16)
        if (!(this.#left >= 0)) throw new NtripRefused(`${this.#target.host} sent something that isn't its stream.`)
        this.#state = this.#left === 0 ? 'end' : 'chunk'
        return true
      }
      case 'chunk': {
        if (this.#b.length === 0) return false
        const part = this.#b.subarray(0, this.#left)
        out.push(part)
        this.#b = this.#b.subarray(part.length)
        this.#left -= part.length
        if (this.#left === 0) this.#state = 'after'
        return true
      }
      case 'after':
        if (this.#line() === undefined) return false
        this.#state = 'size'
        return true
      case 'end':
        this.#b = new Uint8Array()
        return false
    }
  }

  #refuse(line: string): never {
    const code = /^\S+\s+(\d{3})/.exec(line)?.[1]
    if (code === '401' || code === '403') throw new NtripRefused(`${this.#target.host} didn't accept the user name or password: ${line}`, true)
    if (code === '404') throw new NtripRefused(`${this.#target.host} has no mount point "${this.#target.path.slice(1)}": ${line}`)
    throw new NtripRefused(`${this.#target.host} refused: ${line || 'it sent an empty answer'}`)
  }
  #refuseMount(table: string): never {
    const mounts = [...new Set([...table.matchAll(/^STR;([^;\r\n]*)/gm)].map((m) => m[1]!).filter(Boolean))]
    const mount = this.#target.path.slice(1)
    throw new NtripRefused(`${mount ? `${this.#target.host} has no mount point "${mount}".` : `Put a mount point after the address of ${this.#target.host}, as /mount.`}${
      mounts.length ? ` It has ${mounts.slice(0, 30).join(', ')}${mounts.length > 30 ? ` and ${mounts.length - 30} more` : ''}.` : ''}`)
  }
}

/** s between the positions sent to the service */
export const GGA_EVERY = 30
export interface GgaFix extends LatLngAlt {
  /** NMEA's: 1 GPS, 2 DGPS, 4 RTK fixed, 5 RTK float */
  quality: number
  sats: number
  hdop: number
}
/** A vehicle's own position, while it has a 3D fix. TP GetLiveGga. */
export function liveFix(s: { gpsstatus: number; lat: number; lng: number; altasl: number; satcount: number; gpshdop: number }): GgaFix | undefined {
  if (s.gpsstatus < 3 || (s.lat === 0 && s.lng === 0)) return undefined
  return { lat: s.lat, lng: s.lng, alt: s.altasl, quality: { 4: 2, 5: 5, 6: 4 }[s.gpsstatus] ?? 1, sats: Math.trunc(s.satcount), hdop: s.gpshdop }
}
/** ddmm.mm. TP ToNmeaDegMin. */
function degMin(degrees: number, width: number): string {
  const hundredths = Math.round(Math.abs(degrees) * 6000) // of a minute
  const whole = Math.trunc(hundredths / 6000)
  return `${String(whole).padStart(width, '0')}${((hundredths % 6000) / 100).toFixed(2).padStart(5, '0')}`
}
/** With its checksum, without a line end. TP SendNMEA. */
export function ggaSentence(f: GgaFix, at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const time = `${two(at.getUTCHours())}${two(at.getUTCMinutes())}${two(at.getUTCSeconds())}.${two(Math.trunc(at.getUTCMilliseconds() / 10))}`
  const s = ['GPGGA', time, degMin(f.lat, 2), f.lat < 0 ? 'S' : 'N', degMin(f.lng, 3), f.lng < 0 ? 'W' : 'E', f.quality, two(f.sats), f.hdop.toFixed(1), f.alt.toFixed(2), 'M', '0', 'M', '0.0', '0'].join(',')
  let sum = 0
  for (const c of s) sum ^= c.charCodeAt(0)
  return `$${s}*${sum.toString(16).toUpperCase().padStart(2, '0')}`
}
