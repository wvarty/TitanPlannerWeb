/** Plays one source for each place that shows video, and hands its still encoded pictures to the windows that watch. */
import { createSocket, type Socket as Udp } from 'node:dgram'
import { connect } from 'node:net'
import { open, rm, mkdir, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { videoMethods, VideoChannel, VideoPacket, VideoStatus } from '@tgcs/core/api/services-video.ts'
import { sourceName, type VideoSource } from '@tgcs/core/camera/stream.ts'
import type { Fetch } from '../http.ts'
import { downloadDefinition } from './definition.ts'
import { plain, playHls, playMjpeg } from './http.ts'
import { MpegTs } from './mpegts.ts'
import { AnnexB, Pictures, type Emit } from './nal.ts'
import { findGStreamer, playPipeline } from './pipeline.ts'
import { parseRtp, RtpReceiver } from './rtp.ts'
import { playRtsp } from './rtsp.ts'

type Codec = 'H264' | 'H265'
/** Packets a window may have before it: encoded ones until it is skipped ahead, whole pictures less, for they are large. */
const BEHIND = 90, BEHIND_PICTURES = 2
/** What is kept for a window that begins to watch. */
const KEEP = 1200, KEEP_BYTES = 48 << 20
/** TP counts the seconds without a picture from here on. */
const QUIET = 3000
/** A video window that is closed ends its stream, yet one that only changes its place keeps it. */
const ALONE = 4000
/** RTSP begins anew after it broke off. */
const AGAIN = 2000

interface Watcher { channel: VideoChannel; send: (p: VideoPacket) => void; behind: number; skip: boolean; latest: VideoPacket | null }

class Channel {
  readonly name: VideoChannel
  status: VideoStatus
  abort: AbortController | null = null
  ended: Promise<void> = Promise.resolve()
  config: VideoPacket | null = null
  kept: VideoPacket[] = []
  bytes = 0
  last = 0
  /** since when no window has watched it */
  alone = 0
  constructor(name: VideoChannel) { this.name = name; this.status = { channel: name, run: 0, state: 'off', name: '', source: null, width: 0, height: 0, quiet: 0, error: '' } }
}

const udp = (port: number): Promise<Udp> => new Promise((resolve, reject) => {
  const s = createSocket({ type: 'udp4' })
  s.once('error', (e) => { s.close(); reject(e) })
  s.bind(port, () => { s.removeAllListeners('error'); s.on('error', () => {}); try { s.setRecvBufferSize(4 << 20) } catch { /* the system's limit is lower */ } resolve(s) })
})
const until = (signal: AbortSignal): Promise<void> => new Promise((resolve) => { if (signal.aborted) resolve(); else signal.addEventListener('abort', () => { resolve() }, { once: true }) })

export interface VideoOptions { dataDir: string; logDir: string; fetch: Fetch; emit: (event: 'videoStatus', s: VideoStatus) => void }

export class Video {
  readonly #options: VideoOptions
  readonly #channels: Record<VideoChannel, Channel> = { hud: new Channel('hud'), gimbal: new Channel('gimbal') }
  readonly #watchers = new Map<string, Watcher>()
  readonly #listeners = new Map<number, Udp>()
  readonly #files = new Map<number, { file: FileHandle; path: string; writing: Promise<unknown> }>()
  readonly #timer: NodeJS.Timeout
  #auto = ''
  #opened = false
  #id = 0
  #program: string | undefined
  readonly handlers: Handlers<typeof videoMethods>

  constructor(options: VideoOptions) {
    this.#options = options
    this.#timer = setInterval(() => { this.#tick() }, 1000)
    this.#timer.unref()
    this.handlers = {
      'video.start': (p) => this.start(p.channel, p.source, p.name),
      'video.stop': (p) => this.stop(p.channel),
      'video.status': () => Object.values(this.#channels).map((c) => c.status),
      'video.watch': (p, ctx) => this.#watch(p.channel, p.watcher, ctx.progress, ctx.signal),
      'video.ack': (p) => { this.#ack(p.watcher, p.count) },
      'video.report': (p) => { this.#report(p) },
      'video.gstreamer': async (p) => { const g = await findGStreamer(options.dataDir, p.program); if (g) this.#program = g.program; return g },
      'video.auto': (p) => this.#listen(p.listen, p.open),
      'video.create': (p) => this.#create(p.extension, p.name),
      'video.write': async ({ id, data }) => {
        const f = this.#file(id)
        // one after the other: a chunk written while another one is would land anywhere
        const done = f.writing.then(() => f.file.appendFile(data))
        f.writing = done.catch(() => {})
        await done
      },
      'video.close': async ({ id, keep }) => {
        const f = this.#file(id)
        this.#files.delete(id)
        await f.writing
        await f.file.close()
        if (!keep) await rm(f.path, { force: true })
      },
      'video.definition': (p, ctx) => downloadDefinition(options.fetch, p.url, ctx.signal),
    }
  }

  // ---- sources

  async start(channel: VideoChannel, source: VideoSource, name = sourceName(source)): Promise<VideoStatus> {
    const c = this.#channels[channel], run = this.#end(c)
    this.#set(c, { state: 'connecting', name, source, width: 0, height: 0, quiet: 0, error: '' })
    // its ports and devices must be free before the next one takes them
    await c.ended
    if (c.status.run !== run) return c.status
    if (source.kind === 'device') return c.status
    const abort = new AbortController()
    c.abort = abort
    c.last = Date.now()
    const emit: Emit = (p) => { if (c.status.run === run) this.#packet(c, p) }
    // The size stays: it is the stream's until a window says another, and a window says a size once. Zeroed here, a stream that came
    // back was never shown again
    const failed = (why: string): void => { if (c.status.run === run) { this.#clear(c); this.#set(c, { state: 'connecting', error: why }) } }
    c.ended = this.#play(source, emit, abort.signal, failed, () => c.last > 0 && c.status.state === 'playing').then(() => 'The video stopped', plain).then((error) => {
      if (c.status.run !== run || abort.signal.aborted) return
      c.abort = null
      this.#clear(c)
      this.#set(c, { state: 'error', error, width: 0, height: 0, quiet: 0 })
    })
    return c.status
  }
  async stop(channel: VideoChannel): Promise<void> {
    const c = this.#channels[channel]
    this.#end(c)
    this.#set(c, { state: 'off', name: '', source: null, width: 0, height: 0, quiet: 0, error: '' })
    await c.ended
  }
  /** Ends what plays; from now on nothing of it is shown. */
  #end(c: Channel): number {
    c.status = { ...c.status, run: c.status.run + 1 }
    c.abort?.abort()
    c.abort = null
    this.#clear(c)
    return c.status.run
  }
  #clear(c: Channel): void {
    c.config = null; c.kept = []; c.bytes = 0
    for (const w of this.#watchers.values()) if (w.channel === c.name) { w.skip = false; w.latest = null; w.send({ t: 'clear' }) }
  }
  #set(c: Channel, s: Partial<VideoStatus>): void {
    c.status = { ...c.status, ...s }
    this.#options.emit('videoStatus', c.status)
  }

  async #play(s: VideoSource, emit: Emit, signal: AbortSignal, failed: (why: string) => void, played: () => boolean): Promise<void> {
    switch (s.kind) {
      case 'device': return
      case 'rtsp': for (;;) {
        // a stream that played is worth waiting for; an address that never worked is not
        try { await playRtsp(s.url, emit, signal); return } catch (e) { if (!played() || signal.aborted) throw e; failed(plain(e)) }
        for (;;) {
          await Promise.race([until(signal), new Promise((r) => setTimeout(r, AGAIN))])
          if (signal.aborted) return
          let began = false
          try { await playRtsp(s.url, (p) => { began = true; emit(p) }, signal); return } catch (e) { if (signal.aborted) return; failed(plain(e)); if (began) continue }
        }
      }
      case 'rtp': case 'mpegts': {
        this.#listeners.get(s.port)?.close()
        this.#listeners.delete(s.port)
        const socket = await udp(s.port).catch((e: NodeJS.ErrnoException) => { throw e.code === 'EADDRINUSE' ? new Error(`Another program uses UDP port ${s.port}`) : e })
        let rtp = s.kind === 'rtp' ? new RtpReceiver(s.codec, emit) : null
        const ts = new MpegTs(emit), raw = new AnnexB(new Pictures(null, emit))
        socket.on('message', (d) => {
          if (rtp) rtp.push(d)
          else if (d[0] === 0x47) ts.push(d)
          // transport stream within RTP (RFC 2250)
          else if (d[0]! >> 6 === 2 && d[12] === 0x47) ts.push(d.subarray(12))
          else if (d[0]! >> 6 === 2) {
            const payload = parseRtp(d)?.payload
            // only H.265 has 1 in the second byte, its layer and time level
            if (payload && payload.length > 2) { rtp = new RtpReceiver(payload[1] === 1 && !(payload[0]! & 0x81) ? 'H265' : 'H264', emit); rtp.push(d) }
          } else raw.push(d)
        })
        await until(signal)
        rtp?.close()
        await new Promise<void>((resolve) => { socket.close(() => { resolve() }) })
        return
      }
      case 'tcp': {
        const socket = connect({ host: s.host, port: s.port, timeout: 10_000 }), stop = (): void => { socket.destroy() }
        signal.addEventListener('abort', stop, { once: true })
        if (signal.aborted) stop()
        socket.setNoDelay(true)
        const ts = new MpegTs(emit), raw = new AnnexB(new Pictures(null, emit))
        let kind: 'ts' | 'raw' | null = null
        try {
          await new Promise<void>((resolve, reject) => {
            socket.on('timeout', () => { socket.destroy(new Error(kind ? 'The stream stopped' : "The address doesn't answer")) })
            socket.on('data', (d) => { try { kind ??= d[0] === 0x47 ? 'ts' : 'raw'; if (kind === 'ts') ts.push(d); else raw.push(d) } catch (e) { reject(e as Error) } })
            socket.on('error', reject)
            socket.on('close', () => { resolve() })
          })
        } finally { socket.destroy(); signal.removeEventListener('abort', stop) }
        if (!signal.aborted) throw new Error('The server ended the stream')
        return
      }
      case 'mjpeg': return playMjpeg(s.url, emit, signal, failed)
      case 'hls': return playHls(s.url, emit, signal)
      case 'pipeline': {
        this.#program ??= (await findGStreamer(this.#options.dataDir))?.program
        if (!this.#program) throw new Error("GStreamer isn't installed. Pipelines need it; RTSP, UDP, HLS and MJPEG streams and cameras play without it.")
        return playPipeline(this.#program, s.text, emit, signal)
      }
    }
  }

  // ---- pictures

  #packet(c: Channel, p: VideoPacket): void {
    if (p.t === 'config') { c.config = p; c.kept = []; c.bytes = 0 } else {
      c.last = Date.now()
      const size = 'data' in p ? p.data.length : 0
      if (p.t !== 'unit' || p.key) { c.kept = []; c.bytes = 0 }
      if (p.t !== 'unit' || p.key || c.kept.length) { c.kept.push(p); c.bytes += size }
      // too long without a key frame: a new window waits for the next
      if (c.kept.length > KEEP || c.bytes > KEEP_BYTES) { c.kept = []; c.bytes = 0 }
      if (c.status.state !== 'playing' || c.status.quiet || c.status.error) this.#set(c, { state: 'playing', quiet: 0, error: '' })
    }
    for (const w of this.#watchers.values()) if (w.channel === c.name) this.#give(w, p)
  }
  #give(w: Watcher, p: VideoPacket): void {
    if (p.t === 'unit') {
      if (w.behind > BEHIND) w.skip = true
      if (w.skip && p.key && w.behind <= BEHIND) w.skip = false
      if (w.skip) return
    } else if (p.t !== 'config' && w.behind >= BEHIND_PICTURES) { w.latest = p; return }
    w.behind++
    w.send(p)
  }
  async #watch(channel: VideoChannel, id: string, send: (p: VideoPacket) => void, signal: AbortSignal): Promise<void> {
    const c = this.#channels[channel], w: Watcher = { channel, send, behind: 0, skip: false, latest: null }
    if (c.config) this.#give(w, c.config)
    // all of them: the picture now is made from every one since the key frame
    for (const p of c.kept) { w.behind++; send(p) }
    this.#watchers.set(id, w)
    await until(signal)
    if (this.#watchers.get(id) === w) this.#watchers.delete(id)
  }
  #ack(id: string, count: number): void {
    const w = this.#watchers.get(id)
    if (!w) return
    w.behind = Math.max(0, w.behind - count)
    if (w.latest && w.behind < BEHIND_PICTURES) { const p = w.latest; w.latest = null; w.behind++; w.send(p) }
  }
  #report(p: { channel: VideoChannel; run: number; width?: number | undefined; height?: number | undefined; error?: string | undefined }): void {
    const c = this.#channels[p.channel]
    if (p.run !== c.status.run || !c.status.source) return
    if (p.error) {
      this.#end(c)
      this.#set(c, { state: 'error', error: p.error, width: 0, height: 0, quiet: 0 })
    } else if (p.width && p.height && (p.width !== c.status.width || p.height !== c.status.height || c.status.state !== 'playing')) this.#set(c, { state: 'playing', width: p.width, height: p.height, error: '' })
  }
  #tick(): void {
    const g = this.#channels.gimbal
    if ([...this.#watchers.values()].some((w) => w.channel === 'gimbal') || !g.status.source) g.alone = 0
    else if (!g.alone) g.alone = Date.now()
    // its window was closed, here or as a window of its own
    else if (Date.now() - g.alone > ALONE) void this.stop('gimbal')
    for (const c of Object.values(this.#channels)) {
      const { state, source, quiet } = c.status, since = Date.now() - c.last
      if (state !== 'playing' || source?.kind === 'device') continue
      const now = since > QUIET ? Math.floor(since / 1000) : 0
      if (now !== quiet) this.#set(c, { quiet: now })
    }
  }

  // ---- streams that begin by themselves

  async #listen(listen: readonly { port: number; codec: Codec; label: string }[], opens: readonly { source: VideoSource; label: string }[]): Promise<void> {
    const key = JSON.stringify(listen)
    if (key !== this.#auto) {
      this.#auto = key
      for (const s of this.#listeners.values()) s.close()
      this.#listeners.clear()
      for (const l of listen) {
        const taken = Object.values(this.#channels).some(({ status: { source: s } }) => s && 'port' in s && s.port === l.port)
        // someone else has the port: then it isn't for us
        const socket = taken ? null : await udp(l.port).catch(() => null)
        if (!socket) continue
        if (this.#auto !== key) { socket.close(); return }
        this.#listeners.set(l.port, socket)
        // once, as in TP: after Stop the stream would come straight back
        socket.once('message', () => {
          if (this.#listeners.get(l.port) !== socket) return
          socket.close()
          this.#listeners.delete(l.port)
          if (this.#channels.hud.status.state === 'off') void this.start('hud', { kind: 'rtp', port: l.port, codec: l.codec }, l.label)
        })
      }
    }
    if (this.#opened) return
    this.#opened = true
    const first = opens[0]
    if (first && this.#channels.hud.status.state === 'off') void this.start('hud', first.source, first.label)
  }

  // ---- files

  #file(id: number): { file: FileHandle; path: string; writing: Promise<unknown> } {
    const f = this.#files.get(id)
    if (!f) throw new Error('The file is closed')
    return f
  }
  async #create(extension: string, name?: string): Promise<{ id: number; path: string }> {
    const d = new Date(), two = (n: number): string => String(n).padStart(2, '0')
    const stem = name?.replace(/[\\/:*?"<>|]/g, '_') ?? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`
    await mkdir(this.#options.logDir, { recursive: true })
    for (let i = 1; ; i++) {
      const path = join(this.#options.logDir, `${stem}${i > 1 ? ` ${i}` : ''}.${extension}`)
      try {
        const file = await open(path, 'wx'), id = ++this.#id
        this.#files.set(id, { file, path, writing: Promise.resolve() })
        return { id, path }
      } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || i > 99) throw e }
    }
  }

  async close(): Promise<void> {
    clearInterval(this.#timer)
    for (const s of this.#listeners.values()) s.close()
    this.#listeners.clear()
    for (const c of Object.values(this.#channels)) this.#end(c)
    await Promise.all(Object.values(this.#channels).map((c) => c.ended))
    await Promise.all([...this.#files.values()].map(async (f) => { await f.writing; await f.file.close() }))
    this.#files.clear()
  }
}
