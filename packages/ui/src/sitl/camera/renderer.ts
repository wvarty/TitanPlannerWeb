/**
 * Draws what a camera in a vehicle's nose sees: satellite pictures over real terrain under a sky with clouds, then the lens and
 * the sensor of an FPV camera and, for the analog one, its radio link. The maintainer's ardupilot-sitl, sitl_video.py Renderer.
 */
import { cameraPicture, isAnalog, type CameraMode } from '@tgcs/core/api/services-camera.ts'
import { Clipmap } from './clipmap.ts'
import { filter, program, sharpen, target, use, type GL, type Program, type Target, type Values } from './gl.ts'
import { EARTH, HEIGHT, IMAGE, mercator, TILE } from './layers.ts'
import { NOISE, noisePicture } from './noise.ts'
import * as shaders from './shaders.ts'
import type { TileStore } from './tiles.ts'

/**
 * A level's pictures are drawn only inside a circle this many tiles in radius, whose center is up to AHEAD tiles ahead of the
 * camera. Its window of tiles is centered there too and always reaches further: a tile is loaded before the circle comes to it.
 */
const REACH = IMAGE.n / 2 - 1, AHEAD = IMAGE.n / 2 - 1.25
/** The ground is one mesh of rings round the point under the camera, 2.4 % further out each time, m. */
const RINGS = 540, SEGMENTS = 720, RING_FIRST = 0.4, RING_LAST = 160_000
/** m the lens is kept above the ground */
export const CAMERA_HEIGHT = 0.4
const SUN_ELEVATION = 40, CLOUD_BASE = 2400, CLOUD_COVER = 0.42
/**
 * The lens: vertical field of view at its center (degrees), barrel distortion, color fringing; the sensor: saturation, noise, how
 * much a bright light smears down its column, darker corners, s to read it out.
 */
const analog = { view: 76, k1: 0.2, k2: 0.04, fringe: 0.0045, saturation: 0.86, grain: 0.03, smear: 0.035, vignette: 0.36, readout: 0.01 }
const digital = { view: 64, k1: 0.12, k2: 0.015, fringe: 0.0018, saturation: 1.1, grain: 0.016, smear: 0, vignette: 0.18, readout: 0.016 }
const cameras: Record<CameraMode, typeof digital> = { 'Analog 480p': analog, 'Digital 720p': digital, 'Digital 1080p': { ...digital, grain: 0.014 } }

export interface View {
  lat: number; lng: number
  /** m above sea level; what is under the ground is put on it */
  alt: number
  /** radians */
  roll: number; pitch: number; yaw: number
  /** the motors turn */
  shake: boolean
}
type Vec3 = [number, number, number]
type Axes = readonly [Vec3, Vec3, Vec3]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Right, up and back of a camera that looks along the body's nose: east, north, up. */
export function cameraAxes(roll: number, pitch: number, yaw: number): Axes {
  const [cr, sr, cp, sp, cy, sy] = [Math.cos(roll), Math.sin(roll), Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)]
  return [[sy * sp * sr + cy * cr, cy * sp * sr - sy * cr, -cp * sr], [cy * sr - sy * sp * cr, -sy * sr - cy * sp * cr, cp * cr], [-sy * cp, -cy * cp, -sp]]
}
const radius = (ring: number) => RING_FIRST * (RING_LAST / RING_FIRST) ** (ring / (RINGS - 1))
/** Rings of vertices round the camera and their triangles, the furthest ring first. */
function groundMesh(): { points: Float32Array; index: Uint32Array } {
  const points = new Float32Array((RINGS * SEGMENTS + 1) * 2), index = new Uint32Array(((RINGS - 1) * 2 + 1) * SEGMENTS * 3)
  let to = 0
  for (let k = 0; k < RINGS; k++) for (let j = 0; j < SEGMENTS; j++) {
    const a = (j * 2 * Math.PI) / SEGMENTS
    points[to++] = radius(k) * Math.sin(a)
    points[to++] = radius(k) * Math.cos(a)
  }
  to = 0
  // counter-clockwise seen from above
  for (let k = RINGS - 2; k >= 0; k--) for (let j = 0; j < SEGMENTS; j++) {
    const a = k * SEGMENTS + j, b = k * SEGMENTS + ((j + 1) % SEGMENTS), c = a + SEGMENTS, d = b + SEGMENTS
    for (const i of [a, d, c, a, b, d]) index[to++] = i
  }
  for (let j = 0; j < SEGMENTS; j++) for (const i of [RINGS * SEGMENTS, (j + 1) % SEGMENTS, j]) index[to++] = i
  return { points, index }
}

type Name = 'sky' | 'ground' | 'bright' | 'shrink' | 'blur' | 'camera' | 'analog' | 'pack'
/** What the cameras of all vehicles share. */
export class Shared {
  readonly gl: GL
  readonly programs: Record<Name, Program>
  readonly noise: WebGLTexture
  /** the scene's edges are smoothed with so many samples */
  readonly samples: number
  readonly #triangle: WebGLVertexArrayObject
  readonly #ground: WebGLVertexArrayObject

  constructor(gl: GL) {
    this.gl = gl
    if (!gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('OES_texture_float_linear')) throw new Error("This computer's graphics can't draw the camera's picture")
    const s = shaders
    this.programs = {
      sky: program(gl, s.skyVertex, s.skyFragment, 'in_pos'), ground: program(gl, s.groundVertex, s.groundFragment, 'in_en'),
      bright: program(gl, s.quadVertex, s.brightFragment, 'in_pos'), shrink: program(gl, s.quadVertex, s.shrinkFragment, 'in_pos'),
      blur: program(gl, s.quadVertex, s.blurFragment, 'in_pos'), camera: program(gl, s.cameraVertex, s.cameraFragment, 'in_pos'),
      analog: program(gl, s.quadVertex, s.analogFragment, 'in_pos'), pack: program(gl, s.quadVertex, s.packFragment, 'in_pos'),
    }
    const counts = [...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array)]
    this.samples = Math.min(...counts.filter((n) => n > 1), Infinity)
    if (!Number.isFinite(this.samples)) this.samples = 0
    this.noise = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.noise)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NOISE, NOISE, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePicture())
    gl.generateMipmap(gl.TEXTURE_2D)
    filter(gl, gl.TEXTURE_2D, { mipmaps: true, repeat: true })
    sharpen(gl, gl.TEXTURE_2D, 8)
    const mesh = groundMesh()
    this.#triangle = this.#vertices(new Float32Array([-1, -1, 3, -1, -1, 3]))
    this.#ground = this.#vertices(mesh.points, mesh.index)
  }
  #vertices(points: Float32Array, index?: Uint32Array): WebGLVertexArrayObject {
    const gl = this.gl, array = gl.createVertexArray()
    gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    if (index) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
    }
    gl.bindVertexArray(null)
    return array
  }
  /** One triangle over all of the picture. */
  fill(): void {
    this.gl.bindVertexArray(this.#triangle)
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3)
  }
  /** The rings of the ground up to so far, the furthest first. */
  ground(reach: number): void {
    const gl = this.gl, ring = Math.min(RINGS - 1, Math.max(1, Math.ceil(Math.log(reach / RING_FIRST) / Math.log(RING_LAST / RING_FIRST) * (RINGS - 1))))
    const skip = (RINGS - 1 - ring) * SEGMENTS * 6
    gl.bindVertexArray(this.#ground)
    gl.drawElements(gl.TRIANGLES, ((RINGS - 1) * 2 + 1) * SEGMENTS * 3 - skip, gl.UNSIGNED_INT, skip * 4)
  }
}

interface Waiting { buffer: WebGLBuffer; done: WebGLSync | null; at: number; dt: number }
export interface Picture { data: Uint8Array<ArrayBuffer>; width: number; height: number; /** when it was drawn, ms */ at: number }

export class Renderer {
  readonly #shared: Shared
  readonly #store: TileStore
  readonly #image: Clipmap
  readonly #height: Clipmap
  #mode: CameraMode = 'Digital 720p'
  #frames: { draw: WebGLFramebuffer; buffer: WebGLRenderbuffer | null; scene: Target; glow1: [Target, Target]; glow2: [Target, Target]; camera: Target; link: Target; pack: Target } | undefined
  /** the half width and height of the picture, as tangents of angles, and of the scene the lens takes it from */
  #half: [number, number] = [1, 1]
  #sceneHalf: [number, number] = [1, 1]
  /** being read back, the oldest first, and what is free for the next */
  #waiting: Waiting[] = []
  #buffers: WebGLBuffer[] = []
  #exposure = 0.6
  /** the place the clouds and the ground's grain are laid out from, Mercator */
  #anchor: { x: number; y: number } | undefined
  /** m the wind has carried the clouds, east and north */
  #drift: [number, number] = [0, 0]
  #axes: Axes | undefined
  #ground = 0
  #roll = 0
  #rolling = 0
  #rollSpeed = 0
  #clock = 0

  constructor(shared: Shared, store: TileStore) {
    this.#shared = shared
    this.#store = store
    this.#image = new Clipmap(shared.gl, IMAGE, store)
    this.#height = new Clipmap(shared.gl, HEIGHT, store)
  }
  get mode(): CameraMode { return this.#mode }
  /** tiles still to come */
  get loading(): number { return this.#image.layers.loading + this.#height.layers.loading }
  /** pictures drawn and not read back yet */
  get waiting(): number { return this.#waiting.length }

  setMode(mode: CameraMode): void {
    if (this.#frames && mode === this.#mode) return
    this.#release()
    this.#mode = mode
    const gl = this.#shared.gl, { width: w, height: h } = cameraPicture[mode], { view, k1, k2 } = cameras[mode]
    const t = Math.tan((view * Math.PI) / 360)
    this.#half = [(t * w) / h, t]
    const r2 = this.#half[0] ** 2 + t ** 2
    // how much further out the lens sees than one without distortion
    const reach = 1 + k1 * r2 + k2 * r2 * r2
    this.#sceneHalf = [this.#half[0] * reach * 1.02, t * reach * 1.02]
    const [sw, sh] = [w, h].map((v) => Math.round((v * Math.min(reach, 1.3)) / 16) * 16) as [number, number]
    const light = (by: number) => target(gl, sw / by, sh / by, gl.RGBA16F)
    const scene = light(1)
    let buffer: WebGLRenderbuffer | null = null, draw = scene.frame
    if (this.#shared.samples) {
      buffer = gl.createRenderbuffer()
      draw = gl.createFramebuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.#shared.samples, gl.RGBA16F, sw, sh)
      gl.bindFramebuffer(gl.FRAMEBUFFER, draw)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer)
    }
    this.#frames = {
      draw, buffer, scene, glow1: [light(4), light(4)], glow2: [light(16), light(16)],
      camera: target(gl, w, h, gl.RGBA8), link: target(gl, w, h, gl.RGBA8), pack: target(gl, w / 4, (h * 3) / 2, gl.RGBA8),
    }
    this.#buffers = Array.from({ length: 3 }, () => {
      const b = gl.createBuffer()
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b)
      gl.bufferData(gl.PIXEL_PACK_BUFFER, (w * h * 3) / 2, gl.STREAM_READ)
      return b
    })
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
  }

  /** Puts tiles that have come on the card, for so many ms at most. */
  take(budget: number): void {
    const until = performance.now() + budget, { done } = this.#store
    while (done.length && performance.now() < until) {
      const { key, data } = done.shift()!
      ;(key.kind === 'image' ? this.#image : this.#height).receive(key, data)
    }
    this.#image.finish()
  }

  /**
   * Draws the picture, which read() has a moment later. `dt`: s since the last. `weak`: how bad the analog signal is, 0..1.
   * `wind`: m/s the air moves east and north. False when three are still being read back: this one is left out.
   */
  render(view: View, dt: number, weak: number, wind: readonly [number, number], at: number): boolean {
    const f = this.#frames, buffer = this.#buffers.shift()
    if (!f || !buffer) return false
    const { gl, programs } = this.#shared, m = cameras[this.#mode], { width: w, height: h } = cameraPicture[this.#mode]
    this.#clock += dt
    const here = mercator(view.lat, view.lng), now = performance.now()
    // to one unit of Mercator, here
    const meters = EARTH * Math.cos((view.lat * Math.PI) / 180)
    // the pictures reach furthest the way the camera faces (pointing straight down, it faces nowhere)
    const axes = cameraAxes(view.roll, view.pitch, view.yaw), [right, up, back] = axes
    const ahead = [-back[0] * AHEAD, back[1] * AHEAD] as const
    const imageLevels = this.#image.layers.update(here.x, here.y, now, ahead), heightLevels = this.#height.layers.update(here.x, here.y, now)
    this.take(6)
    this.#ground = this.#height.layers.height(here.x, here.y) ?? this.#ground
    const alt = Math.max(view.alt, this.#ground + CAMERA_HEIGHT)
    if (!this.#anchor || Math.hypot(here.x - this.#anchor.x, here.y - this.#anchor.y) * meters > 200_000) this.#anchor = here
    this.#drift[0] += wind[0] * dt
    this.#drift[1] += wind[1] * dt
    // mid-morning, as in most of the imagery
    const azimuth = ((view.lat >= 0 ? 150 : 30) * Math.PI) / 180, elevation = (SUN_ELEVATION * Math.PI) / 180
    const sun: Vec3 = [Math.sin(azimuth) * Math.cos(elevation), Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)]
    const above = alt - this.#ground
    const common: Values = {
      u_sun: sun, u_cam: [(here.x - this.#anchor.x) * meters, (this.#anchor.y - here.y) * meters, alt], u_noise: 0,
      // clear sky near the layer of clouds
      u_cloud: [this.#ground + CLOUD_BASE, CLOUD_COVER * Math.min(1, Math.max(0, (CLOUD_BASE - 300 - above) / 500)), -this.#drift[0], -this.#drift[1]],
    }

    // The scene: the sky first, then the ground from the horizon inwards, so that nearer ground covers further ground. Seen from
    // the middle of the rings that order is exact, and needs no depth buffer.
    const [tx, ty] = this.#sceneHalf
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.enable(gl.CULL_FACE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.draw)
    gl.viewport(0, 0, f.scene.width, f.scene.height)
    this.#bind(0, gl.TEXTURE_2D, this.#shared.noise)
    use(gl, programs.sky, { ...common, u_right: right.map((v) => v * tx), u_up: up.map((v) => v * ty), u_fwd: back.map((v) => -v) })
    this.#shared.fill()
    ;[...this.#height.textures, ...this.#image.textures].forEach((t, i) => this.#bind(i + 1, gl.TEXTURE_2D_ARRAY, t))
    use(gl, programs.ground, {
      ...common, u_view_proj: project(axes, tx, ty), u_inv_s: 1 / meters, u_dem_texel: meters / 2 ** HEIGHT.zoom / TILE, u_ground: this.#ground,
      u_dem: 1, u_dem_lv: heightLevels, u_luma: 2, u_chroma: 3, u_have: 4, u_img_lv: imageLevels, u_reach: [...ahead, REACH], u_sharp: 0,
    })
    this.#shared.ground(Math.min(RING_LAST, Math.max(30_000, 3570 * Math.sqrt(Math.max(above, 1)) * 1.3 + 20_000)))
    gl.disable(gl.CULL_FACE)
    if (f.buffer) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.draw)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.scene.frame)
      gl.blitFramebuffer(0, 0, f.scene.width, f.scene.height, 0, 0, f.scene.width, f.scene.height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    }

    // the glow: what overflows the sensor, blurred at two sizes
    const pixel = (t: Target) => [1 / t.width, 1 / t.height], [a1, b1] = f.glow1, [a2, b2] = f.glow2
    this.#pass('bright', a1, f.scene, { u_px: pixel(f.scene), u_exposure: this.#exposure, u_knee: 1 })
    this.#pass('blur', b1, a1, { u_step: [1 / a1.width, 0] })
    this.#pass('blur', a1, b1, { u_step: [0, 1 / a1.height] })
    this.#pass('shrink', a2, a1, { u_px: pixel(a1) })
    this.#pass('blur', b2, a2, { u_step: [1 / a2.width, 0] })
    this.#pass('blur', a2, b2, { u_step: [0, 1 / a2.height] })

    // The camera. Where the sun is in its picture: the lens bends it inwards from where a pinhole would put it.
    const [sx, sy, sz] = [dot(right, sun), dot(up, sun), dot(back, sun)], front = sz < -0.05
    const [su, sv] = front ? [sx / -sz, sy / -sz] : [9, 9], ru = Math.hypot(su, sv)
    let rd = ru
    for (let i = 0; i < 12; i++) rd -= (rd * (1 + m.k1 * rd ** 2 + m.k2 * rd ** 4) - ru) / (1 + 3 * m.k1 * rd ** 2 + 5 * m.k2 * rd ** 4)
    const bend = ru > 0 ? rd / ru : 1
    this.#bind(1, gl.TEXTURE_2D, a1.texture)
    this.#bind(2, gl.TEXTURE_2D, a2.texture)
    this.#bind(3, gl.TEXTURE_2D, this.#shared.noise)
    this.#pass('camera', f.camera, f.scene, {
      u_scene: 0, u_glow1: 1, u_glow2: 2, u_noise: 3, u_sun_uv: [(su / tx) * 0.5 + 0.5, (sv / ty) * 0.5 + 0.5, front ? 1 : 0],
      u_tan: this.#half, u_src_tan: this.#sceneHalf, u_lens: [m.k1, m.k2, m.fringe], u_turn: this.#turned(axes, m.readout, dt),
      u_shake: [view.shake ? 0.0007 : 0, 2.3, Math.random()], u_exposure: this.#exposure, u_sun_q: [su * bend, sv * bend],
      u_look: [m.saturation, m.grain, m.smear, m.vignette], u_seed: [Math.floor(Math.random() * 4096), Math.floor(Math.random() * 4096)],
    })
    let last = f.camera
    if (isAnalog(this.#mode)) {
      this.#hold(weak, dt)
      this.#pass('analog', f.link, last, { u_size: [w, h], u_weak: weak, u_roll: this.#roll, u_time: this.#clock, u_rand: [0, 0, 0, 0].map(() => Math.random()) })
      last = f.link
    }
    this.#pass('pack', f.pack, last, { u_size: [w, h], u_k: h >= 720 ? [0.2126, 0.7152, 0.0722] : [0.299, 0.587, 0.114] })
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
    gl.readPixels(0, 0, f.pack.width, f.pack.height, gl.RGBA, gl.UNSIGNED_BYTE, 0)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.#waiting.push({ buffer, done: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), at, dt })
    gl.flush()
    return true
  }
  #bind(unit: number, kind: number, texture: WebGLTexture): void {
    this.#shared.gl.activeTexture(this.#shared.gl.TEXTURE0 + unit)
    this.#shared.gl.bindTexture(kind, texture)
  }
  #pass(name: Name, to: Target, from: Target, values: Values): void {
    const gl = this.#shared.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame)
    gl.viewport(0, 0, to.width, to.height)
    this.#bind(0, gl.TEXTURE_2D, from.texture)
    use(gl, this.#shared.programs[name], { u_tex: 0, ...values })
    this.#shared.fill()
  }
  /** How far the camera turns while its sensor is read out, about its own axes. */
  #turned(axes: Axes, readout: number, dt: number): Vec3 {
    const last = this.#axes
    this.#axes = axes
    if (!last || dt <= 0) return [0, 0, 0]
    const rel = (i: 0 | 1 | 2, j: 0 | 1 | 2) => dot(axes[i], last[j])
    return ([rel(2, 1) - rel(1, 2), rel(0, 2) - rel(2, 0), rel(1, 0) - rel(0, 1)].map((v) => Math.min(0.2, Math.max(-0.2, (0.5 * v * readout) / dt)))) as Vec3
  }
  /** The vertical hold: a signal this weak now and then lets the picture roll for a moment. */
  #hold(weak: number, dt: number): void {
    if (this.#rolling > 0) {
      this.#rolling -= dt
      this.#roll = this.#rolling > 0 ? (((this.#roll + this.#rollSpeed * dt) % 1) + 1) % 1 : 0
    } else if (weak > 0.6 && Math.random() < (weak - 0.6) * 1.2 * dt) {
      this.#rolling = 0.3 + Math.random() * 1.2
      this.#rollSpeed = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 2.1)
    }
  }

  /** The oldest picture that was drawn, once the card is done with it. */
  read(): Picture | undefined {
    const gl = this.#shared.gl, first = this.#waiting[0]
    if (!first || (first.done && gl.clientWaitSync(first.done, 0, 0) === gl.TIMEOUT_EXPIRED)) return undefined
    this.#waiting.shift()
    gl.deleteSync(first.done)
    const { width, height } = cameraPicture[this.#mode], data = new Uint8Array((width * height * 3) / 2)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, first.buffer)
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.#buffers.push(first.buffer)
    // the exposure, as a camera sets it: by the picture it has just made, metered on the middle and lower part
    let sum = 0, count = 0
    for (let y = Math.floor(height * 0.3); y < height * 0.9; y += 8) for (let x = Math.floor(width / 6); x < (width * 5) / 6; x += 8, count++) sum += data[y * width + x]!
    const seen = (sum / count - 16) / 219
    this.#exposure = Math.min(8, Math.max(0.08, this.#exposure * (0.44 / Math.max(seen, 0.03)) ** Math.min(1, first.dt / 0.4)))
    return { data, width, height, at: first.at }
  }

  #release(): void {
    const gl = this.#shared.gl, f = this.#frames
    for (const w of this.#waiting) gl.deleteSync(w.done)
    for (const b of [...this.#buffers, ...this.#waiting.map((w) => w.buffer)]) gl.deleteBuffer(b)
    this.#buffers = []
    this.#waiting = []
    if (!f) return
    for (const t of [f.scene, ...f.glow1, ...f.glow2, f.camera, f.link, f.pack]) {
      gl.deleteFramebuffer(t.frame)
      gl.deleteTexture(t.texture)
    }
    if (f.buffer) {
      gl.deleteRenderbuffer(f.buffer)
      gl.deleteFramebuffer(f.draw)
    }
    this.#frames = undefined
  }
  release(): void {
    this.#release()
    this.#image.release()
    this.#height.release()
  }
}
/** The matrix of a place relative to the camera to the picture, by columns. */
function project([r, u, b]: Axes, tx: number, ty: number): number[] {
  const near = 0.05, far = 400_000, z = (far + near) / (near - far), w = (2 * far * near) / (near - far)
  return [0, 1, 2].flatMap((i) => [r[i]! / tx, u[i]! / ty, b[i]! * z, -b[i]!]).concat(0, 0, w, 0)
}
