/** Draws and encodes the cameras of the simulated vehicles, all on one WebGL context, away from the interface. sitl_video.py Feed. */
import { isAnalog, type CameraFeed } from '@tgcs/core/api/services-camera.ts'
import { Encoder } from './encoder.ts'
import { HEIGHT, mercator, tileHeight, type Fetched } from './layers.ts'
import { CAMERA_HEIGHT, Renderer, Shared, type Picture, type View } from './renderer.ts'
import { TileStore } from './tiles.ts'
import { Track } from './track.ts'

export type ToCamera =
  | { t: 'open' | 'close'; instance: number }
  | { t: 'feed'; instance: number; feed: CameraFeed }
  | { t: 'armed'; instance: number; armed: boolean }
  /** a small picture of what it draws, now and then */
  | { t: 'preview'; instance: number; on: boolean }
export type FromCamera =
  | { t: 'picture'; instance: number; picture: { data: Uint8Array<ArrayBuffer>; key: boolean; at: number } | null }
  | { t: 'preview'; instance: number; width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }
  /** once a second */
  | { t: 'state'; instance: number; fps: number; loading: number; online: boolean }
  | { t: 'failed'; instance: number; error: string }
  /** the graphics card forgot everything: it takes a new worker */
  | { t: 'lost' }

const post = (m: FromCamera, transfer: Transferable[] = []) => { self.postMessage(m, { transfer }) }
/** The last view stays for so long when the simulator falls silent. */
const HOLD_MS = 1500
/** Pictures a second while nobody watches: they keep the map loaded, and the stream ready to start at once. */
const UNWATCHED = 3, PREVIEWED = 10
const PREVIEW_WIDTH = 320
type Settings = Extract<CameraFeed, { t: 'set' }>

let shared: Shared | undefined
function graphics(): Shared {
  if (shared) return shared
  const canvas = new OffscreenCanvas(1, 1)
  canvas.addEventListener('webglcontextlost', () => { post({ t: 'lost' }) })
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' })
  if (!gl) throw new Error("This computer's graphics can't draw the camera's picture")
  return (shared = new Shared(gl))
}

class Drawer {
  armed = false
  preview = false
  readonly #instance: number
  readonly #track = new Track()
  readonly #store: TileStore
  readonly #renderer: Renderer
  #settings: Settings | undefined
  #encoder: Encoder | undefined
  #opening = false
  #software = false
  #closed = false
  #timer: ReturnType<typeof setTimeout> | undefined
  #due = performance.now()
  #last = 0
  #held: { view: View; at: number } | undefined
  /** the map's height at home, once it is there */
  #home: number | undefined
  #live = false
  #weather = 0.5
  #previewed = 0
  #made = 0
  #since = performance.now()
  #taking = false

  constructor(instance: number) {
    this.#instance = instance
    this.#store = new TileStore(() => this.#came())
    this.#renderer = new Renderer(graphics(), this.#store)
  }
  feed(f: CameraFeed): void {
    if (f.t === 'poses') return this.#track.add(f.poses)
    if (f.t === 'key') return this.#encoder?.key()
    const first = !this.#settings, watched = !this.#settings?.watching && f.watching > 0
    this.#settings = f
    if (first) void this.#findHome(f.home)
    if (first || watched) this.#wake()
  }
  #wake(): void {
    clearTimeout(this.#timer)
    this.#due = performance.now()
    this.#tick()
  }

  /** The height above home goes on top of the map's height there: the simulator's own above sea level needn't match the map's. */
  async #findHome({ lat, lng }: Settings['home']): Promise<void> {
    const { x, y } = mercator(lat, lng), n = 2 ** HEIGHT.zoom, tx = x * n, ty = y * n
    while (!this.#closed && this.#home === undefined) {
      const tile: Fetched = await this.#store.load({ kind: 'height', z: HEIGHT.zoom, x: Math.floor(tx), y: Math.floor(ty) }).catch(() => null)
      if (tile && tile !== 'none' && 'heights' in tile) this.#home = tileHeight(tile.heights, tx % 1, ty % 1)
      else await new Promise((r) => { setTimeout(r, 3000) })
    }
  }
  #came(): void {
    if (this.#taking) return
    this.#taking = true
    setTimeout(() => {
      this.#taking = false
      if (!this.#closed) this.#renderer.take(4)
    })
  }

  #view(now: number): View | undefined {
    const pose = this.#track.sample(Date.now())
    if (pose) {
      // on the ground until the map's height is there
      const { height, ...at } = pose, alt = this.#home === undefined ? -1e9 : this.#home + height + CAMERA_HEIGHT
      this.#held = { view: { ...at, alt, shake: this.armed }, at: now }
    }
    return this.#held && now - this.#held.at < HOLD_MS ? this.#held.view : undefined
  }

  readonly #tick = (): void => {
    if (this.#closed || !this.#settings) return
    try {
      this.#draw(this.#settings)
    } catch (e) {
      return this.#fail(e)
    }
  }
  #draw(s: Settings): void {
    const now = performance.now(), dt = Math.min((now - this.#last) / 1000, 0.5), view = this.#view(now)
    this.#renderer.setMode(s.mode)
    if (this.#encoder?.mode !== s.mode || this.#encoder.fps !== s.fps) this.#open(s)
    // the air moves away from where the wind comes from
    const from = (s.wind.direction * Math.PI) / 180, speed = 2.5 + 1.6 * s.wind.speed, wind = [-Math.sin(from) * speed, -Math.cos(from) * speed] as const
    if (!view) {
      // Nothing says where it is: there is no stream. The map at home is loaded meanwhile, so that the stream starts with it there.
      if (this.#live) {
        this.#live = false
        post({ t: 'picture', instance: this.#instance, picture: null })
      }
      this.#renderer.render({ ...s.home, alt: -1e9, roll: 0, pitch: 0, yaw: (s.home.heading * Math.PI) / 180, shake: false }, dt, 0, wind, now)
    } else if (!this.#encoder?.behind) {
      // a weak signal comes and goes: the slider sets how bad it is on average
      this.#weather = Math.min(1, Math.max(0, this.#weather + (Math.random() - 0.5) * 0.9 * Math.sqrt(dt) - (this.#weather - 0.5) * 0.6 * dt))
      this.#live = this.#renderer.render(view, dt, isAnalog(s.mode) ? (s.noise / 100) * (0.72 + 0.56 * this.#weather) : 0, wind, now) || this.#live
    }
    this.#last = now
    setTimeout(this.#read, 2)
    if (now - this.#since >= 1000) {
      post({ t: 'state', instance: this.#instance, fps: view ? (this.#made * 1000) / (now - this.#since) : 0, loading: this.#renderer.loading, online: this.#store.online })
      this.#made = 0
      this.#since = now
    }
    const rate = !view ? UNWATCHED : s.watching ? s.fps : Math.min(s.fps, this.preview ? PREVIEWED : UNWATCHED)
    this.#due += 1000 / rate
    if (this.#due < now - 250) this.#due = now
    clearTimeout(this.#timer)
    this.#timer = setTimeout(this.#tick, Math.max(0, this.#due - performance.now()))
  }
  readonly #read = (): void => {
    if (this.#closed || !this.#renderer.waiting) return
    try {
      for (let p = this.#renderer.read(); p; p = this.#renderer.read()) {
        if (!this.#live) continue
        this.#made++
        if (this.#encoder?.mode === this.#renderer.mode) this.#encoder.encode(p)
        this.#show(p)
      }
    } catch (e) {
      return this.#fail(e)
    }
    if (this.#renderer.waiting) setTimeout(this.#read, 2)
  }
  #open({ mode, fps }: Settings): void {
    if (this.#opening) return
    this.#opening = true
    Encoder.open(mode, fps, this.#software, (e) => {
      if (this.#live && !this.#closed) post({ t: 'picture', instance: this.#instance, picture: e }, [e.data.buffer])
    }, (e) => {
      this.#encoder = undefined
      // the graphics card's encoder can fail, or have no room for one more: there is one that needs none
      if (this.#software) this.#fail(e)
      this.#software = true
    }).then((next) => {
      this.#encoder?.close()
      this.#encoder = next
      this.#opening = false
      if (this.#closed) next.close()
    }, (e: unknown) => this.#fail(e))
  }

  #show({ data, width: w, height: h, at }: Picture): void {
    if (!this.preview || at - this.#previewed < 1000 / PREVIEWED - 5) return
    this.#previewed = at
    const by = w / PREVIEW_WIDTH, width = PREVIEW_WIDTH, height = Math.floor(h / by), out = new Uint8ClampedArray(width * height * 4)
    const hd = h >= 720, [kr, kb] = hd ? [0.2126, 0.0722] : [0.299, 0.114], kg = 1 - kr - kb, u0 = w * h, v0 = u0 * 1.25
    for (let y = 0, to = 0; y < height; y++) for (let x = 0; x < width; x++, to += 4) {
      const px = x * by, py = y * by, at = py * w + px, half = ((py >> 1) * w) / 2 + (px >> 1)
      const light = ((data[at]! + data[at + 1]! + data[at + w]! + data[at + w + 1]!) / 4 - 16) / 219
      const red = light + ((data[v0 + half]! - 128) / 112) * (1 - kr), blue = light + ((data[u0 + half]! - 128) / 112) * (1 - kb)
      out[to] = red * 255
      out[to + 1] = ((light - kr * red - kb * blue) / kg) * 255
      out[to + 2] = blue * 255
      out[to + 3] = 255
    }
    post({ t: 'preview', instance: this.#instance, width, height, data: out }, [out.buffer])
  }
  #fail(e: unknown): void {
    if (this.#closed) return
    this.close()
    // with the context gone its answers make no sense, and a new worker is on its way
    if (!shared?.gl.isContextLost()) post({ t: 'failed', instance: this.#instance, error: e instanceof Error ? e.message : String(e) })
  }
  close(): void {
    this.#closed = true
    clearTimeout(this.#timer)
    this.#encoder?.close()
    this.#store.stop()
    this.#renderer.release()
  }
}

const drawers = new Map<number, Drawer>()
const close = (instance: number) => {
  drawers.get(instance)?.close()
  drawers.delete(instance)
}
self.onmessage = ({ data: m }: MessageEvent<ToCamera>) => {
  const drawer = drawers.get(m.instance)
  switch (m.t) {
    case 'open':
      close(m.instance)
      try {
        drawers.set(m.instance, new Drawer(m.instance))
      } catch (e) {
        post({ t: 'failed', instance: m.instance, error: e instanceof Error ? e.message : String(e) })
      }
      break
    case 'close': close(m.instance); break
    case 'feed': drawer?.feed(m.feed); break
    case 'armed': if (drawer) drawer.armed = m.armed; break
    case 'preview': if (drawer) drawer.preview = m.on; break
  }
}
