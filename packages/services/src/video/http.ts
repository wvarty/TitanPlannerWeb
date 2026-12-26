/** Video over HTTP: MJPEG (TP ExtLibs/Utilities/CaptureMJPEG.cs) and HLS (RFC 8216). And a camera's definition file. */
import { get as getHttp, type IncomingMessage } from 'node:http'
import { get as getHttps } from 'node:https'
import { createDecipheriv } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { VideoPacket } from '@tgcs/core/api/services-video.ts'
import { USER_AGENT } from '../http.ts'
import { MpegTs } from './mpegts.ts'
import type { Emit } from './nal.ts'
import { authorization, credentials } from './rtsp.ts'

/** Cameras' servers are rarely correct, which is why it isn't fetch: the parser is lenient here, and the credentials are in the address. */
function open(address: string, signal: AbortSignal, hops = 5, challenge = ''): Promise<IncomingMessage> {
  const { url, user, password } = credentials(address), at = new URL(url)
  return new Promise((resolve, reject) => {
    const request = (at.protocol === 'https:' ? getHttps : getHttp)(at, {
      insecureHTTPParser: true, signal, timeout: 15_000, agent: false,
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...(user ? { Authorization: authorization(challenge, user, password, 'GET', at.pathname + at.search) } : {}) },
    }, (r) => {
      const status = r.statusCode ?? 0
      if (status >= 300 && status < 400 && r.headers.location && hops > 0) { r.resume(); resolve(open(new URL(r.headers.location, at).href, signal, hops - 1)); return }
      if (status === 401 && user && !challenge && r.headers['www-authenticate']) { r.resume(); resolve(open(address, signal, hops, r.headers['www-authenticate'])); return }
      if (status !== 200) { r.resume(); reject(new Error(status === 401 ? 'The server wants a user name and password: http://user:password@address' : `The server answered ${status} ${r.statusMessage ?? ''}`.trim())); return }
      resolve(r)
    })
    request.on('timeout', () => { request.destroy(new Error("The server doesn't answer")) })
    request.on('error', reject)
  })
}

const JPEG_START = Buffer.from([0xff, 0xd8]), BLANK = Buffer.from('\r\n\r\n')
/** The pictures of a multipart/x-mixed-replace stream. Content-Length may be missing: then a picture ends at the next boundary. */
export class Multipart {
  #buffer = Buffer.alloc(0)
  #boundary: Buffer
  #length = -1
  #inside = false
  #picture: (jpeg: Uint8Array) => void
  constructor(boundary: string, picture: (jpeg: Uint8Array) => void) { this.#boundary = Buffer.from(`--${boundary.replace(/^--/, '')}`); this.#picture = picture }
  push(data: Uint8Array): void {
    this.#buffer = Buffer.concat([this.#buffer, data])
    for (;;) {
      const b = this.#buffer
      if (!this.#inside) {
        const mark = b.indexOf(this.#boundary), end = mark < 0 ? -1 : b.indexOf(BLANK, mark)
        if (end < 0) { if (b.length > 1 << 20) throw new Error("The address doesn't give an MJPEG stream"); return }
        const n = /content-length:\s*(\d+)/i.exec(b.toString('latin1', mark, end))?.[1]
        this.#length = n ? Number(n) : -1
        this.#inside = true
        this.#buffer = b.subarray(end + 4)
        continue
      }
      const end = this.#length >= 0 ? this.#length : b.indexOf(this.#boundary)
      if (end < 0 || b.length < end) { if (b.length > 64 << 20) throw new Error("The address doesn't give an MJPEG stream"); return }
      const from = b.subarray(0, end).indexOf(JPEG_START)
      if (from >= 0) this.#picture(new Uint8Array(b.subarray(from, end)))
      this.#inside = false
      this.#buffer = b.subarray(end)
    }
  }
}
/** One connection; `playMjpeg` keeps at it. */
async function mjpeg(url: string, emit: Emit, signal: AbortSignal): Promise<void> {
  const r = await open(url, signal), type = r.headers['content-type'] ?? ''
  const picture = (data: Uint8Array): void => { emit({ t: 'jpeg', at: Date.now(), data }) }
  if (/video\/mp2t/i.test(type)) { const ts = new MpegTs(emit); for await (const d of r) ts.push(d as Uint8Array); return }
  if (/^text\/html/i.test(type)) { r.destroy(); throw new Error("The address gives a web page, not an MJPEG stream") }
  const parts = new Multipart(/boundary="?([^";]+)"?/i.exec(type)?.[1]?.trim() ?? '', picture)
  // a stream that stops without ending is begun again
  r.setTimeout(10_000, () => { r.destroy(new Error('The stream stopped')) })
  for await (const d of r) parts.push(d as Uint8Array)
}
/** Tries again each second until stopped, as TP does. `failed` hears why the last attempt ended. */
export async function playMjpeg(url: string, emit: Emit, signal: AbortSignal, failed: (why: string) => void): Promise<void> {
  while (!signal.aborted) {
    try { await mjpeg(url, emit, signal); failed('The server ended the stream') } catch (e) { if (!signal.aborted) failed(plain(e)) }
    await sleep(1000, undefined, { signal }).catch(() => {})
  }
}
export const plain = (e: unknown): string => {
  const x = e as NodeJS.ErrnoException & { address?: string; port?: number }
  return x.code === 'ECONNREFUSED' ? `${x.address ?? 'The server'}${x.port ? `:${x.port}` : ''} refuses the connection` : x.code === 'ENOTFOUND' ? "The address can't be found"
    : x.code === 'EHOSTUNREACH' || x.code === 'ENETUNREACH' ? "The address can't be reached" : x.code === 'EADDRINUSE' ? `Another program uses port ${x.port ?? ''}`.trim() : x.message || String(e)
}

async function body(url: string, signal: AbortSignal, limit: number): Promise<Buffer> {
  const r = await open(url, signal), parts: Buffer[] = []
  let size = 0
  for await (const d of r) { parts.push(d as Buffer); size += (d as Buffer).length; if (size > limit) { r.destroy(); throw new Error('The answer is too long') } }
  return Buffer.concat(parts)
}
const attribute = (line: string, name: string): string => new RegExp(`(?:^|[,:])${name}=(?:"([^"]*)"|([^,]*))`).exec(line)?.slice(1).find((x) => x !== undefined) ?? ''
/** The newest segments first time, then every new one, shown at the pace of their time stamps. */
export async function playHls(address: string, emit: Emit, signal: AbortSignal): Promise<void> {
  const creds = credentials(address), auth = (u: string): string => creds.user ? u.replace('://', `://${encodeURIComponent(creds.user)}:${encodeURIComponent(creds.password)}@`) : u
  let list = creds.url, text = (await body(auth(list), signal, 1 << 20)).toString('utf8')
  if (!text.startsWith('#EXTM3U')) throw new Error("The address doesn't give an HLS playlist")
  if (text.includes('#EXT-X-STREAM-INF')) {
    const lines = text.split(/\r?\n/), best = lines.flatMap((l, i) => l.startsWith('#EXT-X-STREAM-INF') ? [{ rate: Number(attribute(l, 'BANDWIDTH')), uri: lines.slice(i + 1).find((u) => u && !u.startsWith('#')) ?? '' }] : []).sort((a, b) => b.rate - a.rate)[0]
    if (!best?.uri) throw new Error('The HLS playlist names no stream')
    list = new URL(best.uri, list).href
    text = (await body(auth(list), signal, 1 << 20)).toString('utf8')
  }
  let base = -1, start = 0, due = 0, done = -1, over = false
  const queue: { due: number; packet: VideoPacket }[] = []
  const ts = new MpegTs((packet) => { queue.push({ due, packet }) }, (time) => {
    const ms = time / 90
    // a jump is another program, or the 33 bits ran over
    if (base < 0 || Math.abs(start + ms - base - due) > 10_000) { base = ms; start = due = Math.max(Date.now(), due) } else due = start + ms - base
  })
  const play = async (): Promise<void> => {
    for (;;) {
      const next = queue[0]
      if (!next && over) return
      const wait = next ? next.due - Date.now() : 50
      if (wait > 2) { await sleep(wait, undefined, { signal }); if (!next) continue }
      if (!next) continue
      queue.shift()
      if (next.packet.t === 'unit') next.packet.at = Date.now()
      emit(next.packet)
    }
  }
  const fetchAll = async (): Promise<void> => {
  for (;;) {
    const lines = text.split(/\r?\n/), first = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)?.[1] ?? 0), target = Number(/#EXT-X-TARGETDURATION:(\d+)/.exec(text)?.[1] ?? 4)
    if (text.includes('#EXT-X-MAP')) throw new Error("This HLS stream is in MP4 segments, which can't be shown: MPEG-TS segments can")
    const ended = text.includes('#EXT-X-ENDLIST'), segments: { n: number; uri: string; key: string }[] = []
    let key = ''
    for (const l of lines) {
      if (l.startsWith('#EXT-X-KEY')) key = attribute(l, 'METHOD') === 'NONE' ? '' : l
      else if (l && !l.startsWith('#')) segments.push({ n: first + segments.length, uri: new URL(l, list).href, key })
    }
    // a live stream begins near its end
    const fresh = segments.filter((s) => s.n > done).slice(done < 0 && !ended ? -2 : 0)
    for (const s of fresh) {
      let data = await body(auth(s.uri), signal, 256 << 20)
      if (s.key) {
        if (attribute(s.key, 'METHOD') !== 'AES-128') throw new Error(`The HLS stream is protected (${attribute(s.key, 'METHOD')})`)
        const iv = attribute(s.key, 'IV'), vector = iv ? Buffer.from(iv.slice(2).padStart(32, '0'), 'hex') : Buffer.alloc(16)
        if (!iv) vector.writeUInt32BE(s.n, 12)
        const d = createDecipheriv('aes-128-cbc', await body(auth(new URL(attribute(s.key, 'URI'), list).href), signal, 16), vector)
        data = Buffer.concat([d.update(data), d.final()])
      }
      if (data[0] !== 0x47) throw new Error("The HLS stream's segments aren't MPEG-TS")
      done = s.n
      ts.push(data); ts.flush()
      while ((queue.at(-1)?.due ?? 0) - Date.now() > 10_000) await sleep(500, undefined, { signal })
    }
    if (ended) { over = true; return }
    if (!fresh.length) await sleep(target * 500, undefined, { signal })
    text = (await body(auth(list), signal, 1 << 20)).toString('utf8')
  }
  }
  await Promise.all([fetchAll(), play()])
}
