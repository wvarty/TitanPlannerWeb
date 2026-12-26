/** Plays H.264 and H.265 through a <video>, for a page without WebCodecs: one that came by http, as a phone's from a laptop. */
import type { VideoPacket } from '@tgcs/core/api/services-video.ts'
import { fragment, SCALE, startFilm } from '@tgcs/core/camera/fmp4.ts'
import type { Picture } from './player.ts'

type Source = typeof MediaSource
/** iPhones have only the managed one. */
const sources = (): Source | undefined => (globalThis as { ManagedMediaSource?: Source }).ManagedMediaSource ?? (globalThis as { MediaSource?: Source }).MediaSource
export const needsFilm = (): boolean => typeof VideoDecoder === 'undefined'
type Unit = Extract<VideoPacket, { t: 'unit' }>

/** s that it may be behind the newest picture before it runs faster, and before it jumps */
const NEAR = 0.25, FAR = 1
/** s that are kept behind it */
const KEEP = 10

function joined(parts: readonly Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer> {
  if (parts.length === 1) return parts[0]!
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return all
}

export class FilmPlayer {
  readonly #show: (p: Picture, at: number) => void
  readonly #fail: (error: string) => void
  readonly #ack: (count: number) => void
  #codec = ''
  #video: HTMLVideoElement | undefined
  #media: MediaSource | undefined
  #buffer: SourceBuffer | undefined
  #waiting: { data: Uint8Array<ArrayBuffer>; count: number }[] = []
  #appending = 0
  #n = 0
  /** where the next picture goes, in ticks */
  #end = 0
  #long = SCALE / 30
  #last = 0
  #errors = 0
  constructor(show: (p: Picture, at: number) => void, fail: (error: string) => void, ack: (count: number) => void) { this.#show = show; this.#fail = fail; this.#ack = ack }

  config(codec: string): void {
    this.reset()
    this.#codec = codec
    this.#ack(1)
  }
  reset(): void {
    this.#close()
    this.#codec = ''
    this.#errors = 0
  }
  #close(): void {
    const v = this.#video
    this.#video = this.#media = this.#buffer = undefined
    this.#waiting = []
    this.#appending = 0
    if (!v) return
    v.pause()
    URL.revokeObjectURL(v.src)
    v.removeAttribute('src')
    v.load()
    v.remove()
  }
  unit(p: Unit): void {
    // it begins at a key picture
    if (!this.#codec || (!this.#video && !p.key)) return this.#ack(1)
    if (!this.#video && !this.#open(p.data)) return this.#ack(1)
    // pictures come when they are taken: the time between two is how long one is
    const since = p.at - this.#last
    if (this.#last && since > 4 && since < 250) this.#long += (since * SCALE / 1000 - this.#long) * 0.1
    this.#last = p.at
    const long = Math.round(this.#long)
    this.#waiting.push({ data: fragment(this.#codec, ++this.#n, this.#end, long, p.key, p.data), count: 1 })
    this.#end += long
    this.#next()
  }
  #open(key: Uint8Array): boolean {
    const Media = sources(), film = startFilm(this.#codec, key)
    if (!film) return false
    if (!Media?.isTypeSupported(film.mime)) {
      this.#fail(`This device can’t show this ${this.#codec.startsWith('avc1') ? 'H.264' : 'H.265'} video (${this.#codec}).`)
      this.#codec = ''
      return false
    }
    const media = new Media(), video = document.createElement('video')
    video.muted = video.playsInline = video.disableRemotePlayback = true
    // iOS doesn't play one that is not in the page
    video.setAttribute('aria-hidden', 'true')
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1'
    this.#video = video
    this.#media = media
    this.#n = this.#end = this.#last = 0
    this.#waiting = [{ data: film.start, count: 0 }]
    const broken = () => this.#video === video && this.#again()
    media.addEventListener('sourceopen', () => {
      if (this.#media !== media || this.#buffer) return
      try {
        const buffer = (this.#buffer = media.addSourceBuffer(film.mime))
        buffer.addEventListener('updateend', () => { if (this.#buffer === buffer) this.#appended() })
        buffer.addEventListener('error', broken)
        this.#next()
      } catch { broken() }
    })
    video.addEventListener('error', broken)
    const next = () => video.requestVideoFrameCallback(() => {
      if (this.#video !== video) return
      this.#errors = 0
      this.#show({ image: video, width: video.videoWidth, height: video.videoHeight }, Date.now())
      next()
    })
    next()
    video.src = URL.createObjectURL(media)
    document.body.append(video)
    return true
  }
  /** A damaged stream ends a player: the next one begins at the next key picture. */
  #again(): void {
    const owed = this.#waiting.reduce((n, w) => n + w.count, 0) + this.#appending
    this.#close()
    if (owed) this.#ack(owed)
    if (++this.#errors > 5) {
      this.#codec = ''
      this.#fail('The video can’t be played on this device.')
    }
  }
  #next(): void {
    const buffer = this.#buffer, all = this.#waiting
    if (!buffer || buffer.updating || !all.length) return
    this.#waiting = []
    this.#appending = all.reduce((n, w) => n + w.count, 0)
    try {
      buffer.appendBuffer(joined(all.map((w) => w.data)))
    } catch { this.#again() }
  }
  #appended(): void {
    const count = this.#appending, video = this.#video!, buffer = this.#buffer!
    this.#appending = 0
    if (count) this.#ack(count)
    const { buffered } = buffer
    if (buffered.length) {
      const first = buffered.start(0), end = buffered.end(buffered.length - 1), behind = end - video.currentTime
      // what is seen is what is now
      if (behind > FAR || video.currentTime < buffered.start(buffered.length - 1)) video.currentTime = Math.max(buffered.start(buffered.length - 1), end - 0.1)
      else video.playbackRate = behind > NEAR ? 1.15 : 1
      if (video.paused) video.play().catch(() => undefined)
      if (video.currentTime - first > KEEP * 2 && !this.#waiting.length) return buffer.remove(first, video.currentTime - KEEP)
    }
    this.#next()
  }
}
