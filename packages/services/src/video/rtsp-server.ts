/**
 * A small RTSP 1.0 server (RFC 2326) for one live H.264 stream (RFC 6184), over UDP or in the RTSP connection, to any
 * number of players. Any path is answered with the stream. From the maintainer's ardupilot-sitl, sitl_video.py RtspServer.
 */
import { randomBytes } from 'node:crypto'
import { createSocket, type Socket as Udp } from 'node:dgram'
import { createServer, type Server, type Socket } from 'node:net'

/** bytes of RTP payload: fits an Ethernet frame */
const PACKET = 1400
const TIMEOUT_S = 60
/** pictures waiting to go out: 3 seconds at the highest rate */
const WAITING = 180
const REPORT_MS = 3000
const ANY = '0.0.0.0'

interface Player {
  socket: Socket
  address: string
  session: string
  transport: 'udp' | 'tcp' | undefined
  /** the ports it takes RTP and RTCP on, or its channels in the connection */
  pair: [number, number]
  playing: boolean
  /** it has had a key frame */
  started: boolean
  seen: number
  out: { packets: Buffer[]; report: Buffer | undefined }[]
  sending: boolean
}

const bind = (port: number): Promise<Udp | undefined> => new Promise((resolve) => {
  const s = createSocket('udp4')
  s.once('error', () => { s.close(); resolve(undefined) })
  s.bind(port, ANY, () => { s.removeAllListeners('error'); s.on('error', () => {}); resolve(s) })
})
/** RTP goes from an even port and RTCP from the next. */
async function udpPair(): Promise<{ rtp: Udp; rtcp: Udp }> {
  for (let port = 6970; port < 7400; port += 2) {
    const rtp = await bind(port), rtcp = rtp && await bind(port + 1)
    if (rtp && rtcp) return { rtp, rtcp }
    rtp?.close()
  }
  throw new Error('No free UDP ports for the video')
}

export class RtspServer {
  /** there is a stream to play: not before its first picture, nor after end() */
  live = false
  /** how many play it, or whether there is one, has changed */
  onChange: () => void = () => {}
  /** a player waits for a key frame */
  onKey: () => void = () => {}
  readonly #server: Server
  readonly #rtp: Udp
  readonly #rtcp: Udp
  readonly #players = new Set<Player>()
  readonly #ssrc = randomBytes(4).readUInt32BE()
  #seq = randomBytes(2).readUInt16BE()
  #stamp = 0
  #sentPackets = 0
  #sentBytes = 0
  #reported = 0
  #stream: { sps: Uint8Array; pps: Uint8Array; bitrate: number; fps: number } | undefined

  private constructor(server: Server, rtp: Udp, rtcp: Udp) {
    this.#server = server
    this.#rtp = rtp
    this.#rtcp = rtcp
    server.on('error', () => {}).on('connection', (s) => this.#accept(s))
    // receiver reports, and what players send to open a firewall: a sign that they are still there
    rtcp.on('message', (_, from) => {
      for (const p of this.#players) if (p.transport === 'udp' && p.pair[1] === from.port && p.address === from.address) p.seen = Date.now()
    })
  }
  static async open(port: number): Promise<RtspServer> {
    const server = createServer({ noDelay: true })
    await new Promise<void>((resolve, reject) => {
      server.once('error', (e: NodeJS.ErrnoException) => reject(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use`) : e))
      server.listen(port, ANY, () => { server.removeAllListeners('error'); resolve() })
    })
    try {
      const { rtp, rtcp } = await udpPair()
      return new RtspServer(server, rtp, rtcp)
    } catch (e) {
      server.close()
      throw e
    }
  }
  get port(): number { return (this.#server.address() as { port: number } | null)?.port ?? 0 }
  get watching(): number { return [...this.#players].filter((p) => p.playing).length }

  async close(): Promise<void> {
    this.end()
    const closed = new Promise<void>((r) => { this.#server.close(() => r()) })
    // what was sent last goes out
    await pause(5)
    for (const s of [this.#rtp, this.#rtcp]) s.close()
    await closed
  }

  /** What the stream is, for the players that ask. From here on there is one. */
  setStream(sps: Uint8Array, pps: Uint8Array, bitrate: number, fps: number): void {
    this.#stream = { sps, pps, bitrate, fps }
    if (this.live) return
    this.live = true
    this.onChange()
  }
  /**
   * The stream is over, as when a camera loses power: its players are told and hung up on, and one that asks for it is
   * turned away until there is another.
   */
  end(): void {
    const was = this.live
    this.live = false
    const bye = Buffer.alloc(8)
    bye.writeUInt8(0x81, 0)
    bye.writeUInt8(203, 1)
    bye.writeUInt16BE(1, 2)
    bye.writeUInt32BE(this.#ssrc, 4)
    for (const p of [...this.#players]) {
      // over TCP the closed connection says it
      if (p.playing && p.transport === 'udp') this.#rtcp.send(Buffer.concat([this.#report(), bye]), p.pair[1], p.address, () => {})
      this.#drop(p)
    }
    if (was) this.onChange()
  }

  /** One picture to every player. `at`: ms on a steady clock. */
  send(nals: readonly Uint8Array[], key: boolean, at: number): void {
    this.#stamp = Math.floor(at * 90) % 0x1_0000_0000
    const packets: Buffer[] = []
    nals.forEach((nal, n) => {
      const last = n === nals.length - 1
      if (nal.length <= PACKET) return packets.push(this.#packet(last, [], nal))
      // too long for one packet: FU-A fragments, each led by the unit's type and marks for its first and last
      const head = (nal[0]! & 0xe0) | 28, type = nal[0]! & 31
      for (let from = 1; from < nal.length; from += PACKET) {
        const end = from + PACKET >= nal.length
        packets.push(this.#packet(last && end, [head, type | (from === 1 ? 0x80 : 0) | (end ? 0x40 : 0)], nal.subarray(from, from + PACKET)))
      }
    })
    this.#sentPackets += packets.length
    this.#sentBytes += packets.reduce((n, p) => n + p.length - 12, 0)
    const now = Date.now()
    const report = now - this.#reported > REPORT_MS ? this.#report() : undefined
    if (report) this.#reported = now
    for (const p of [...this.#players]) {
      if (!p.playing) continue
      if (!p.started) {
        // a player can only begin at a key frame
        if (!key) { this.onKey(); continue }
        p.started = true
      }
      // it went away without saying so, or doesn't take the stream as fast as it comes
      if ((p.transport === 'udp' && now - p.seen > (TIMEOUT_S + 15) * 1000) || p.out.length >= WAITING) { this.#drop(p); continue }
      p.out.push({ packets, report })
      void this.#write(p)
    }
  }
  #packet(marker: boolean, lead: readonly number[], data: Uint8Array): Buffer {
    this.#seq = (this.#seq + 1) & 0xffff
    const b = Buffer.allocUnsafe(12 + lead.length + data.length)
    b.writeUInt8(0x80, 0)
    b.writeUInt8(96 | (marker ? 0x80 : 0), 1)
    b.writeUInt16BE(this.#seq, 2)
    b.writeUInt32BE(this.#stamp, 4)
    b.writeUInt32BE(this.#ssrc, 8)
    lead.forEach((v, i) => b.writeUInt8(v, 12 + i))
    b.set(data, 12 + lead.length)
    return b
  }
  /** An RTCP sender report: ties the stream's clock to the time of day. */
  #report(): Buffer {
    const now = Date.now() / 1000 + 2_208_988_800, b = Buffer.alloc(28)
    b.writeUInt8(0x80, 0)
    b.writeUInt8(200, 1)
    b.writeUInt16BE(6, 2)
    ;[this.#ssrc, Math.floor(now), Math.floor((now % 1) * 2 ** 32), this.#stamp, this.#sentPackets % 2 ** 32, this.#sentBytes % 2 ** 32]
      .forEach((v, i) => b.writeUInt32BE(v, 4 + 4 * i))
    return b
  }

  /** Each player has its own turn, so that a slow one holds up nobody else. */
  async #write(p: Player): Promise<void> {
    if (p.sending) return
    p.sending = true
    for (let next = p.out[0]; next && this.#players.has(p); next = p.out[0]) {
      const { packets, report } = next
      if (p.transport === 'udp') {
        for (let i = 0; i < packets.length && this.#players.has(p); i += 24) {
          // not all at once: a big key frame would overflow the player's socket
          if (i) await pause(1)
          if (!this.#players.has(p)) break
          for (const b of packets.slice(i, i + 24)) this.#rtp.send(b, p.pair[0], p.address, () => {})
        }
        if (report && this.#players.has(p)) this.#rtcp.send(report, p.pair[1], p.address, () => {})
      } else {
        const lead = (channel: number, b: Buffer) => Buffer.of(0x24, channel, b.length >> 8, b.length & 255)
        const data = Buffer.concat([...packets.flatMap((b) => [lead(p.pair[0], b), b]), ...(report ? [lead(p.pair[1], report), report] : [])])
        await new Promise<void>((r) => { p.socket.write(data, () => r()) })
      }
      p.out.shift()
    }
    p.sending = false
  }
  #drop(p: Player): void {
    if (!this.#players.delete(p)) return
    p.out.length = 0
    p.socket.end()
    // one that takes nothing more would keep it open
    setTimeout(() => p.socket.destroy(), 300)
    if (p.playing) this.onChange()
  }

  #accept(socket: Socket): void {
    const p: Player = {
      socket, address: socket.remoteAddress ?? '', session: randomBytes(8).toString('hex').toUpperCase(), transport: undefined, pair: [0, 1],
      playing: false, started: false, seen: Date.now(), out: [], sending: false,
    }
    this.#players.add(p)
    let rest = Buffer.alloc(0)
    const gone = () => this.#drop(p)
    socket.setTimeout(TIMEOUT_S * 3000, () => { if (p.transport !== 'udp' || !p.playing) gone() })
    socket.on('error', gone).on('close', gone).on('end', gone).on('data', (d) => {
      p.seen = Date.now()
      rest = rest.length ? Buffer.concat([rest, d]) : d
      while (this.#players.has(p)) {
        if (rest[0] === 0x24) { // the player's RTCP in the connection
          if (rest.length < 4 || rest.length < 4 + rest.readUInt16BE(2)) return
          rest = rest.subarray(4 + rest.readUInt16BE(2))
          continue
        }
        const end = rest.indexOf('\r\n\r\n')
        if (end < 0) {
          if (rest.length > 65_536) gone()
          return
        }
        const [line = '', ...lines] = rest.toString('latin1', 0, end).trimStart().split('\r\n')
        const headers = new Map(lines.map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]))
        const size = Number(headers.get('content-length') ?? 0)
        if (!(size >= 0 && size <= 65_536)) return gone()
        if (rest.length < end + 4 + size) return
        rest = rest.subarray(end + 4 + size)
        if (!this.#answer(p, line, headers)) return gone()
      }
    })
  }

  /** Answers one request. False to hang up. */
  #answer(p: Player, line: string, headers: ReadonlyMap<string, string>): boolean {
    const [verb = '', url = '', version = '', ...more] = line.split(/\s+/)
    if (!version.startsWith('RTSP/') || more.length) return false
    const method = verb.toUpperCase(), base = url.replace(/\/trackID=\d+$/, '').replace(/\/+$/, '')
    const reply = (status: string, extra: readonly string[] = [], body = ''): true => {
      p.socket.write([`RTSP/1.0 ${status}`, `CSeq: ${headers.get('cseq') ?? 0}`, 'Server: ArduPilot SITL camera', ...extra,
        ...(body ? [`Content-Length: ${Buffer.byteLength(body, 'latin1')}`] : []), '', body].join('\r\n'), 'latin1')
      return true
    }
    const session = `Session: ${p.session};timeout=${TIMEOUT_S}`
    const stream = this.live ? this.#stream : undefined
    if (method === 'DESCRIBE' || method === 'SETUP' || method === 'PLAY') {
      // no vehicle: nothing to play
      if (!stream) return reply('503 Service Unavailable')
      if (method === 'DESCRIBE') {
        const { sps, pps, bitrate, fps } = stream, text = (b: Uint8Array) => Buffer.from(b).toString('base64')
        return reply('200 OK', [`Content-Base: ${base}/`, 'Content-Type: application/sdp'], [
          'v=0', `o=- ${this.#ssrc} 1 IN IP4 ${p.socket.localAddress ?? '127.0.0.1'}`, 's=ArduPilot SITL camera', 'c=IN IP4 0.0.0.0', 't=0 0', 'a=type:broadcast', 'a=control:*',
          'a=range:npt=0-', 'm=video 0 RTP/AVP 96', `b=AS:${Math.floor(bitrate / 1000)}`, 'a=rtpmap:96 H264/90000',
          `a=fmtp:96 packetization-mode=1;profile-level-id=${Buffer.from(sps.subarray(1, 4)).toString('hex')};sprop-parameter-sets=${text(sps)},${text(pps)}`,
          `a=framerate:${fps}`, 'a=control:trackID=0', '',
        ].join('\r\n'))
      }
      if (method === 'SETUP') {
        for (const spec of (headers.get('transport') ?? '').split(',')) {
          const [kind = '', ...fields] = spec.split(';').map((f) => f.trim())
          const pairOf = (name: string): [number, number] | undefined => {
            const m = new RegExp(`^${name}=(\\d+)(?:-(\\d+))?$`).exec(fields.find((f) => f.startsWith(`${name}=`)) ?? '')
            return m ? [Number(m[1]), Number(m[2] ?? Number(m[1]) + 1)] : undefined
          }
          const chosen = (transport: 'udp' | 'tcp', pair: [number, number], text: string): true => {
            Object.assign(p, { transport, pair })
            return reply('200 OK', [`Transport: ${text};ssrc=${this.#ssrc.toString(16).toUpperCase().padStart(8, '0')}`, session])
          }
          if (/^RTP\/AVP\/TCP$/i.test(kind)) {
            const pair = pairOf('interleaved') ?? [0, 1]
            if (pair.every((c) => c < 256)) return chosen('tcp', pair, `RTP/AVP/TCP;unicast;interleaved=${pair.join('-')}`)
          } else if (/^RTP\/AVP(\/UDP)?$/i.test(kind) && !fields.includes('multicast')) {
            const pair = pairOf('client_port'), from = this.#rtp.address().port
            // only ever to the address the player connected from
            if (pair?.every((c) => c > 0 && c < 65_536)) return chosen('udp', pair, `RTP/AVP;unicast;client_port=${pair.join('-')};server_port=${from}-${from + 1}`)
          }
        }
        return reply('461 Unsupported Transport')
      }
      if (!p.transport) return reply('455 Method Not Valid in This State')
      reply('200 OK', [session, 'Range: npt=0.000-', `RTP-Info: url=${base}/trackID=0;seq=${(this.#seq + 1) & 0xffff};rtptime=${this.#stamp}`])
      p.started = false
      if (!p.playing) {
        p.playing = true
        this.onChange()
      }
      this.onKey()
      return true
    }
    if (method === 'OPTIONS') return reply('200 OK', ['Public: OPTIONS, DESCRIBE, SETUP, PLAY, PAUSE, TEARDOWN, GET_PARAMETER, SET_PARAMETER'])
    if (method === 'PAUSE') {
      if (p.playing) {
        p.playing = false
        this.onChange()
      }
      return reply('200 OK', [session])
    }
    if (method === 'TEARDOWN') {
      reply('200 OK', [session])
      return false
    }
    return reply(method === 'GET_PARAMETER' || method === 'SET_PARAMETER' ? '200 OK' : '501 Not Implemented', method.endsWith('_PARAMETER') ? [session] : [])
  }
}

/** Shorter than a timer can be on Windows (15 ms), and lets everything else go on. */
async function pause(ms: number): Promise<void> {
  const until = performance.now() + ms
  while (performance.now() < until) await new Promise((r) => { setImmediate(r) })
}
