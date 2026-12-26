/** Turns what the services receive into pictures: WebCodecs for H.264 and H.265, the browser's JPEG, or a capture device of this computer. One for each channel and window. */
import type { VideoChannel, VideoPacket, VideoStatus } from '@tgcs/core/api/services-video.ts'
import { services } from '../stores/clients.ts'
import { onFeed, type VideoFeed } from './feed.ts'
import { FilmPlayer, needsFilm } from './film.ts'
import { reportVideo, useVideo } from './store.ts'

export interface Picture { image: VideoFrame | ImageBitmap | HTMLVideoElement; width: number; height: number }
type Listener = (p: Picture | null) => void

const MANY = 8
const why = (e: unknown): string => {
  const name = (e as Error).name
  return name === 'NotAllowedError' ? 'This program may not use the camera. Allow it in the system’s privacy settings.' : name === 'NotReadableError' ? 'Another program uses it' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'It isn’t there any more' : (e as Error).message
}

class Player {
  readonly #channel: VideoChannel
  readonly #listeners = new Set<Listener>()
  #picture: Picture | null = null
  #end: (() => void) | null = null
  #leaving: number | undefined
  /** for the tests and the measurements: pictures shown, and ms from a picture's last byte to its display */
  shown = 0
  latency = 0
  constructor(channel: VideoChannel) { this.#channel = channel }

  get picture(): Picture | null { return this.#picture }
  listen(cb: Listener): () => void {
    this.#listeners.add(cb)
    clearTimeout(this.#leaving)
    this.#end ??= this.#begin()
    if (this.#picture) cb(this.#picture)
    return () => {
      this.#listeners.delete(cb)
      // a tab that changes sides is back at once
      if (!this.#listeners.size) this.#leaving = window.setTimeout(() => { this.#end?.(); this.#end = null; this.#show(null) }, 500)
    }
  }
  #show(p: Picture | null): void {
    const before = this.#picture
    this.#picture = p
    for (const cb of this.#listeners) cb(p)
    if (before && before.image !== p?.image && 'close' in before.image) before.image.close()
    if (!p) return
    this.shown++
    const s = useVideo.getState()[this.#channel]
    if (s.width !== p.width || s.height !== p.height || s.state !== 'playing') this.#report({ width: p.width, height: p.height })
  }
  #said = ''
  #report(r: { width?: number; height?: number; error?: string }): void {
    const { run } = useVideo.getState()[this.#channel], key = JSON.stringify({ run, ...r })
    if (key === this.#said) return
    this.#said = key
    reportVideo(this.#channel, run, r)
  }

  #begin(): () => void {
    const watcher = crypto.randomUUID()
    let feed: VideoFeed = services
    let watching = new AbortController(), device: (() => void) | undefined, run = -1
    const packets = new Packets((p, at) => { this.latency = Date.now() - at; this.#show(p) }, (error) => { this.#report({ error }) }, (count) => { feed.call('video.ack', { watcher, count }).catch(() => {}) })
    const offAttach = onFeed((f) => {
      feed = f
      watching.abort()
      watching = new AbortController()
      packets.reset()
      f.call('video.watch', { channel: this.#channel, watcher }, { signal: watching.signal, onProgress: (p) => {
        // what was said of the picture before is said again of the next: the services forget it with the stream
        if (p.t === 'clear') { packets.reset(); this.#said = ''; this.#show(null) } else packets.push(p)
      } }).catch(() => {})
    })
    const follow = (s: VideoStatus): void => {
      if (s.run === run) return
      run = s.run
      device?.()
      device = undefined
      if (s.source?.kind === 'device') device = openDevice(s.source, (p) => { this.#show(p) }, (e) => { this.#report({ error: `The capture device didn't start: ${why(e)}` }) })
      else if (s.source === null) this.#show(null)
    }
    follow(useVideo.getState()[this.#channel])
    const offStatus = useVideo.subscribe((s) => { follow(s[this.#channel]) })
    return () => { offAttach(); offStatus(); watching.abort(); device?.(); packets.reset() }
  }
}

function openDevice(s: { deviceId: string; width: number; height: number; fps: number }, show: (p: Picture | null) => void, failed: (e: unknown) => void): () => void {
  let stopped = false, stream: MediaStream | undefined
  const video = document.createElement('video')
  video.muted = true; video.playsInline = true
  const next = (): void => {
    video.requestVideoFrameCallback(() => {
      if (stopped) return
      show({ image: video, width: video.videoWidth, height: video.videoHeight })
      next()
    })
  }
  const close = (): void => { stopped = true; stream?.getTracks().forEach((t) => { t.stop() }); video.srcObject = null; show(null) }
  navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: s.deviceId }, ...(s.width && { width: { ideal: s.width }, height: { ideal: s.height } }), ...(s.fps && { frameRate: { ideal: s.fps } }) } }).then(async (got) => {
    stream = got
    // stopped while it opened
    if (stopped) { got.getTracks().forEach((t) => { t.stop() }); return }
    got.getVideoTracks()[0]?.addEventListener('ended', () => { if (!stopped) { close(); failed(new Error('It was unplugged')) } })
    video.srcObject = got
    next()
    await video.play()
  }).catch((e: unknown) => { if (!stopped) failed(e) })
  return close
}

/** The decoders of one stream. */
class Packets {
  #show: (p: Picture, at: number) => void
  #fail: (error: string) => void
  #ack: (count: number) => void
  #decoder: VideoDecoder | null = null
  #codec = ''
  #key = false
  #errors = 0
  #owed = 0
  #last = 0
  #generation = 0
  readonly #film: FilmPlayer | undefined
  constructor(show: (p: Picture, at: number) => void, fail: (error: string) => void, ack: (count: number) => void) {
    this.#show = show; this.#fail = fail; this.#ack = ack
    if (needsFilm()) this.#film = new FilmPlayer(show, fail, ack)
  }

  reset(): void {
    this.#generation++
    this.#film?.reset()
    if (this.#decoder?.state !== 'closed') this.#decoder?.close()
    this.#decoder = null; this.#codec = ''; this.#errors = 0; this.#owed = 0
  }
  #done(): void {
    this.#owed++
    if (this.#decoder && this.#decoder.decodeQueueSize > MANY) return
    this.#ack(this.#owed)
    this.#owed = 0
  }
  push(p: VideoPacket): void {
    const generation = this.#generation
    if (this.#film && p.t === 'config') this.#film.config(p.codec)
    else if (this.#film && p.t === 'unit') this.#film.unit(p)
    else if (p.t === 'config') { this.#codec = p.codec; this.#errors = 0; this.#open(); this.#done() } else if (p.t === 'unit') {
      const d = this.#decoder
      if (p.key) this.#key = true
      if (d?.state === 'configured' && this.#key) {
        this.#last = Math.max(this.#last + 1, p.at * 1000)
        d.decode(new EncodedVideoChunk({ type: p.key ? 'key' : 'delta', timestamp: this.#last, data: p.data }))
      }
      this.#done()
    } else if (p.t === 'jpeg') {
      createImageBitmap(new Blob([p.data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })).then((image) => {
        if (generation !== this.#generation) image.close(); else this.#show({ image, width: image.width, height: image.height }, p.at)
        // one that can't be read is passed over, as TP does
      }, () => {}).finally(() => { if (generation === this.#generation) this.#done() })
    } else if (p.t === 'i420') {
      try {
        const image = new VideoFrame(p.data as Uint8Array<ArrayBuffer>, { format: 'I420', codedWidth: p.width, codedHeight: p.height, timestamp: p.at * 1000 })
        this.#show({ image, width: p.width, height: p.height }, p.at)
      } catch (e) { this.#fail((e as Error).message) }
      this.#done()
    }
  }
  #open(): void {
    if (this.#decoder?.state !== 'closed') this.#decoder?.close()
    this.#key = false
    const codec = this.#codec, name = codec.startsWith('avc1') ? 'H.264' : 'H.265', generation = this.#generation
    const unable = (): void => { if (generation === this.#generation) this.#fail(`This computer can't decode this ${name} video (${codec}).${name === 'H.265' ? ' Set the camera to H.264.' : ''}`) }
    const decoder = new VideoDecoder({
      output: (image) => {
        this.#errors = 0
        if (generation !== this.#generation || this.#decoder !== decoder) { image.close(); return }
        this.#show({ image, width: image.displayWidth, height: image.displayHeight }, image.timestamp / 1000)
      },
      error: (e) => {
        if (generation !== this.#generation || this.#decoder !== decoder) return
        // a damaged picture ends a decoder: the next one begins at the next key frame
        if (++this.#errors > 5) { if (e.name === 'NotSupportedError') unable(); else this.#fail(`The video can't be decoded: ${e.message}`) } else this.#open()
      },
    })
    this.#decoder = decoder
    decoder.addEventListener('dequeue', () => { if (this.#owed && decoder.decodeQueueSize <= MANY) { this.#ack(this.#owed); this.#owed = 0 } })
    // a hardware decoder gives up on a damaged stream sooner than the one in software
    const config: VideoDecoderConfig = { codec, optimizeForLatency: true, ...(this.#errors > 2 && { hardwareAcceleration: 'prefer-software' as const }) }
    try { decoder.configure(config) } catch { unable() }
    void VideoDecoder.isConfigSupported(config).then((s) => { if (!s.supported && this.#errors <= 2) unable() }, unable)
  }
}

const players = new Map<VideoChannel, Player>()
export function player(channel: VideoChannel): Player {
  let p = players.get(channel)
  if (!p) players.set(channel, (p = new Player(channel)))
  return p
}
