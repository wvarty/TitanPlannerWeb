/** An RTSP 1.0 client (RFC 2326) for one video stream: over UDP first, as GStreamer's rtspsrc does, and over the RTSP connection when nothing comes that way. */
import { createHash } from 'node:crypto'
import { createSocket, type Socket as Udp } from 'node:dgram'
import { connect as connectTcp, type Socket } from 'node:net'
import { connect as connectTls } from 'node:tls'
import { USER_AGENT } from '../http.ts'
import { type Codec, type Emit } from './nal.ts'
import { RtpReceiver } from './rtp.ts'

const REPLY = 10_000
/** How long UDP may stay silent before the stream is asked for over TCP. */
const SILENT = 3000
/**
 * A stream that played and then sends nothing for this long has ended, though its server still answers: a camera switched off
 * behind it, a sender that went away. The session is given up, and whoever plays it begins anew. Five seconds is what GStreamer's
 * rtspsrc gives a silent stream by default (its `timeout`) before it tries another way.
 */
export const DEAD = 5000

/** The Authorization header that answers a 401 (RFC 7616 with MD5 as RTSP servers use it, RFC 7617). */
export function authorization(challenge: string, user: string, password: string, method: string, uri: string): string {
  if (!/\bdigest\b/i.test(challenge)) return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`
  const part = (name: string): string => new RegExp(`\\b${name}=(?:"([^"]*)"|([^\\s,]+))`, 'i').exec(challenge)?.slice(1).find((x) => x !== undefined) ?? ''
  const md5 = (s: string): string => createHash('md5').update(s).digest('hex'), realm = part('realm'), nonce = part('nonce')
  const secret = md5(`${user}:${realm}:${password}`), what = md5(`${method}:${uri}`), qop = part('qop').split(',').map((s) => s.trim()).includes('auth')
  const cnonce = md5(String(Math.random())).slice(0, 16)
  const response = md5(qop ? `${secret}:${nonce}:00000001:${cnonce}:auth:${what}` : `${secret}:${nonce}:${what}`)
  const opaque = part('opaque')
  return `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"${qop ? `, qop=auth, nc=00000001, cnonce="${cnonce}"` : ''}${opaque ? `, opaque="${opaque}"` : ''}`
}
/** The address without its user and password, and those two. */
export function credentials(address: string): { url: string; user: string; password: string } {
  const m = /^([a-z]+:\/\/)([^/?#]*)@(.*)$/is.exec(address)
  if (!m) return { url: address, user: '', password: '' }
  const [user = '', ...rest] = m[2]!.split(':'), text = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
  return { url: m[1]! + m[3]!, user: text(user), password: text(rest.join(':')) }
}

export interface SdpVideo { control: string; codec: Codec | 'JPEG'; sets: Uint8Array[] }
/** The first video in an SDP this can play, or why there is none. */
export function sdpVideo(sdp: string): SdpVideo | string {
  let seen = ''
  for (const m of sdp.split(/\r?\n(?=m=)/).slice(1)) {
    const type = /^m=video \S+ \S+ (\d+)/.exec(m)?.[1]
    if (type === undefined) continue
    const name = new RegExp(`^a=rtpmap:${type} ([^/\\s]+)`, 'm').exec(m)?.[1]?.toUpperCase() ?? (type === '26' ? 'JPEG' : type)
    const codec = name === 'H264' || name === 'H265' || name === 'JPEG' ? name : name === 'HEVC' ? 'H265' : null
    if (!codec) { seen = name; continue }
    const fmtp = new RegExp(`^a=fmtp:${type} (.*)$`, 'm').exec(m)?.[1] ?? ''
    const sets = [...fmtp.matchAll(/sprop-(?:parameter-sets|vps|sps|pps)=([^;\s]+)/g)].flatMap((s) => s[1]!.split(',')).map((s) => new Uint8Array(Buffer.from(s, 'base64')))
    return { control: /^a=control:(\S+)/m.exec(m)?.[1] ?? '', codec, sets }
  }
  return seen ? `The stream's video is ${seen}: H.264, H.265 and JPEG can be shown` : 'The stream has no video'
}

interface Reply { status: number; reason: string; headers: Map<string, string>; body: string }
class Connection {
  readonly socket: Socket
  readonly url: string
  #user: string
  #password: string
  #buffer = Buffer.alloc(0)
  #waiting = new Map<number, (r: Reply | Error) => void>()
  #cseq = 0
  #challenge = ''
  session = ''
  onData: (channel: number, data: Uint8Array) => void = () => {}
  /** resolves when the connection ends */
  readonly closed: Promise<Error>
  constructor(address: string, signal: AbortSignal) {
    const { url, user, password } = credentials(address)
    this.url = url; this.#user = user; this.#password = password
    const at = new URL(url.replace(/^rtsp/i, 'http')), host = at.hostname.replace(/^\[|\]$/g, ''), tls = /^rtsps:/i.test(url)
    // cameras sign their own certificates
    this.socket = tls ? connectTls({ host, port: Number(at.port) || 322, rejectUnauthorized: false }) : connectTcp({ host, port: Number(at.port) || 554 })
    this.socket.setNoDelay(true)
    this.closed = new Promise((resolve) => {
      let error: Error | null = null
      this.socket.on('error', (e: NodeJS.ErrnoException) => { error = new Error(e.code === 'ECONNREFUSED' ? `${at.host} refuses the connection` : e.code === 'ENOTFOUND' ? `${host} can't be found` : e.message) })
      this.socket.on('close', () => {
        const e = error ?? new Error('The server ended the stream')
        for (const w of this.#waiting.values()) w(e)
        this.#waiting.clear()
        resolve(e)
      })
    })
    signal.addEventListener('abort', () => { this.socket.destroy() }, { once: true })
    this.socket.on('data', (d) => { this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, d]) : d; this.#read() })
  }
  #read(): void {
    let b = this.#buffer
    for (;;) {
      if (b[0] === 0x24) {
        if (b.length < 4) break
        const n = b.readUInt16BE(2)
        if (b.length < 4 + n) break
        this.onData(b[1]!, b.subarray(4, 4 + n))
        b = b.subarray(4 + n)
        continue
      }
      const end = b.indexOf('\r\n\r\n')
      if (end < 0) { if (b.length > 1 << 20) this.socket.destroy(new Error("The server doesn't speak RTSP")); break }
      const [first = '', ...lines] = b.toString('latin1', 0, end).replace(/^\s+/, '').split('\r\n')
      const headers = new Map(lines.map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()] as const }))
      // two challenges may be offered; digest is the better one
      const digest = lines.find((l) => /^www-authenticate:\s*digest/i.test(l))
      if (digest) headers.set('www-authenticate', digest.slice(digest.indexOf(':') + 1).trim())
      const length = Number(headers.get('content-length') ?? 0)
      if (b.length < end + 4 + length) break
      const status = /^RTSP\/\d\.\d (\d+) ?(.*)/.exec(first), body = b.toString('utf8', end + 4, end + 4 + length)
      b = b.subarray(end + 4 + length)
      if (!status) continue
      const cseq = Number(headers.get('cseq')), w = this.#waiting.get(cseq)
      this.#waiting.delete(cseq)
      w?.({ status: Number(status[1]), reason: status[2]!, headers, body })
    }
    this.#buffer = b
  }
  async ask(method: string, uri: string, headers: Record<string, string> = {}): Promise<Reply> {
    for (let again = false; ; again = true) {
      const cseq = ++this.#cseq, auth = this.#challenge && this.#user ? { Authorization: authorization(this.#challenge, this.#user, this.#password, method, uri) } : {}
      const all = { CSeq: String(cseq), 'User-Agent': USER_AGENT, ...(this.session ? { Session: this.session } : {}), ...auth, ...headers }
      const reply = await new Promise<Reply>((resolve, reject) => {
        const timer = setTimeout(() => { this.#waiting.delete(cseq); reject(new Error("The server doesn't answer")) }, REPLY)
        this.#waiting.set(cseq, (r) => { clearTimeout(timer); if (r instanceof Error) reject(r); else resolve(r) })
        this.socket.write(`${method} ${uri} RTSP/1.0\r\n${Object.entries(all).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`)
      })
      if (reply.status === 401 && !again) {
        this.#challenge = reply.headers.get('www-authenticate') ?? 'Basic'
        if (this.#user) continue
        throw new Error('The server wants a user name and password: rtsp://user:password@address')
      }
      if (reply.status === 401) throw new Error('The server refuses the user name or password')
      return reply
    }
  }
}
const ok = (r: Reply, what: string): Reply => {
  if (r.status === 404) throw new Error('The server has no such stream')
  if (r.status !== 200) throw new Error(`${what}: the server answered ${r.status} ${r.reason}`.trim())
  return r
}
const bound = (port: number, host: string): Promise<Udp> => new Promise((resolve, reject) => {
  const s = createSocket(host.includes(':') ? 'udp6' : 'udp4')
  s.once('error', reject)
  s.bind(port, () => { s.removeAllListeners('error'); s.on('error', () => {}); try { s.setRecvBufferSize(4 << 20) } catch { /* the system's limit is lower */ } resolve(s) })
})
/** RTP wants an even port with the next one for RTCP. */
async function pair(host: string): Promise<[Udp, Udp]> {
  for (let i = 0; i < 20; i++) {
    const a = await bound(0, host), port = a.address().port
    if (port % 2 === 0) { try { return [a, await bound(port + 1, host)] } catch { /* the next one is taken */ } }
    a.close()
  }
  throw new Error('No free UDP ports')
}

/** Plays until the signal aborts. Throws when the stream can't be had or ended. */
export async function playRtsp(url: string, emit: Emit, signal: AbortSignal): Promise<void> {
  for (const transport of ['udp', 'tcp'] as const) {
    if (signal.aborted) return
    if (await session(url, transport, emit, signal)) return
  }
  if (!signal.aborted) throw new Error('The server sends no video')
}
/** False when nothing came this way. */
async function session(address: string, transport: 'udp' | 'tcp', emit: Emit, signal: AbortSignal): Promise<boolean> {
  const own = new AbortController(), c = new Connection(address, AbortSignal.any([signal, own.signal]))
  const sockets: Udp[] = []
  let receiver: RtpReceiver | null = null, alive: NodeJS.Timeout | undefined, silent: NodeJS.Timeout | undefined, dead: NodeJS.Timeout | undefined, playing = '', heard = 0
  try {
    const options = await c.ask('OPTIONS', c.url)
    const described = ok(await c.ask('DESCRIBE', c.url, { Accept: 'application/sdp' }), 'DESCRIBE')
    const video = sdpVideo(described.body)
    if (typeof video === 'string') throw new Error(video)
    const base = described.headers.get('content-base') ?? described.headers.get('content-location') ?? c.url
    const control = /^rtsps?:/i.test(video.control) ? video.control : !video.control || video.control === '*' ? base : `${base.replace(/\/$/, '')}/${video.control}`
    let first: () => void = () => {}
    const begun = new Promise<boolean>((resolve) => { first = () => { resolve(true) } })
    receiver = new RtpReceiver(video.codec, emit, video.sets)
    const take = (d: Uint8Array): void => { heard = Date.now(); first(); receiver?.push(d) }
    let ask = 'RTP/AVP/TCP;unicast;interleaved=0-1', channel = 0
    if (transport === 'udp') {
      sockets.push(...await pair(c.socket.remoteAddress ?? ''))
      sockets[0]!.on('message', take)
      const port = sockets[0]!.address().port
      ask = `RTP/AVP;unicast;client_port=${port}-${port + 1}`
    }
    const set = await c.ask('SETUP', control, { Transport: ask })
    if (transport === 'udp' && set.status !== 200) return false
    const chosen = ok(set, 'SETUP').headers.get('transport') ?? ''
    channel = Number(/interleaved=(\d+)/.exec(chosen)?.[1] ?? 0)
    if (/interleaved/.test(chosen)) c.onData = (n, d) => { if (n === channel) take(d) }
    const [id = '', ...more] = (set.headers.get('session') ?? '').split(';')
    c.session = id.trim()
    const server = /server_port=(\d+)/.exec(chosen)?.[1], remote = /source=([^;\s]+)/.exec(chosen)?.[1] ?? c.socket.remoteAddress
    // opens the way back through a NAT or firewall
    if (server && remote && sockets[0]) sockets[0].send(Uint8Array.of(0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), Number(server), remote, () => {})
    playing = base
    ok(await c.ask('PLAY', base, { Range: 'npt=0.000-' }), 'PLAY')
    const timeout = Number(/timeout=(\d+)/.exec(more.join(';'))?.[1] ?? 60)
    const keep = /GET_PARAMETER/.test(options.headers.get('public') ?? '') ? 'GET_PARAMETER' : 'OPTIONS'
    alive = setInterval(() => { c.ask(keep, base).catch(() => {}) }, Math.max(5, timeout / 2) * 1000)
    const came = await Promise.race([begun, c.closed.then(() => true), new Promise<boolean>((resolve) => { silent = setTimeout(() => { resolve(false) }, transport === 'udp' ? SILENT : REPLY) })])
    if (!came) return false
    dead = setInterval(() => { if (heard && Date.now() - heard > DEAD) c.socket.destroy(new Error('The stream stopped')) }, 500)
    const end = await c.closed
    if (signal.aborted) return true
    throw end
  } catch (e) {
    if (signal.aborted) return true
    throw e
  } finally {
    clearInterval(alive); clearTimeout(silent); clearInterval(dead)
    receiver?.close()
    for (const s of sockets) s.close()
    if (playing && !c.socket.destroyed && !signal.aborted) c.ask('TEARDOWN', playing).catch(() => {}).finally(() => { own.abort() })
    else own.abort()
  }
}
