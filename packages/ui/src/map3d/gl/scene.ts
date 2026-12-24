/** Draws a frame of the 3D map. The order is TP Map3D.RenderFrame's; what is in it comes from engine.ts. */
import {
  BufferAttribute, BufferGeometry, Camera, CustomBlending, DataTexture, DoubleSide, GLSL3, InterleavedBuffer, InterleavedBufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, NoColorSpace, OneFactor, OneMinusSrcAlphaFactor, RawShaderMaterial, RedFormat, RepeatWrapping, Scene, SrcAlphaFactor, Texture, UnsignedByteType, Vector2, Vector3, Vector4,
  WebGLRenderer, ZeroFactor, type IUniform, type ShaderMaterialParameters,
} from 'three'
import { CLOUD_FADE, CLOUD_LAYERS, CLOUD_SEED, CLOUD_TEXTURE, cloudCoverages, cloudTexture, DETAIL_DRIFT, DETAIL_WEIGHT, WEATHER_DRIFT, WEATHER_SCALE, WEATHER_STRENGTH } from '@tpn/core/map3d/clouds.ts'
import type { Mat4, Vec3 } from '@tpn/core/map3d/matrix.ts'
import { buildIndices, FLOATS, surfaceIndexCount, type TileMesh } from '@tpn/core/map3d/mesh.ts'
import { FADE_FROM_PIXELS, type TerrainQuadtree, type TerrainTile } from '@tpn/core/map3d/quadtree.ts'
import type { TerrainGpu } from '@tpn/core/map3d/terrain.ts'
import { centerLat, fogRange, TILE_SIZE, tileMeters } from '@tpn/core/map3d/tiles.ts'
import { Atlas } from './atlas.ts'
import { Lines, Quads, Walls } from './batches.ts'
import * as S from './shaders.ts'

type Rgb = readonly [number, number, number]
export interface ModelDraw { model: BufferGeometry; matrix: Mat4; color: Rgb; opacity: number }
export interface FrameView {
  eye: Vec3
  /** turns the world to the camera, which is at 0, 0, 0 */
  view: Mat4
  terrainProjection: Mat4
  overlayProjection: Mat4
  near: number
  /** tangents of half the angles across and up */
  tan: readonly [number, number]
  right: Vec3
  up: Vec3
  forward: Vec3
  radius: number
  ground: number
  sky: { top: Rgb; horizon: Rgb }
  originE: number
  originN: number
  clouds: { density: number; base: number; time: number } | undefined
  tree: TerrainQuadtree
  models: ModelDraw[]
}
/** the mission and the vehicle's, in meters */
export const OVERLAY_NEAR = 0.1

const indices = new Map<number, BufferAttribute>()
const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, unknown>, o: Partial<ShaderMaterialParameters> = {}) =>
  new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), side: DoubleSide,
    blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor,
    // the canvas stays opaque: three makes it one with alpha, and the page would show through
    blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor, ...o,
  })
const still = <M extends Mesh>(m: M): M => Object.assign(m, { matrixAutoUpdate: false, matrixWorldAutoUpdate: false, frustumCulled: false })
/** Shares one material between meshes that differ in some uniforms. */
const sets = (m: RawShaderMaterial, set: (u: Record<string, IUniform>) => void) => () => {
  set(m.uniforms)
  m.uniformsNeedUpdate = true
}
const scene = (...children: Mesh[]): Scene => {
  const s = new Scene()
  s.matrixAutoUpdate = s.matrixWorldAutoUpdate = false
  if (children.length) s.add(...children)
  return s
}
const wrap = (v: number): number => v - Math.floor(v)

export class Gl implements TerrainGpu<ImageBitmap> {
  readonly renderer: WebGLRenderer
  readonly atlas: Atlas
  /** drawn against the terrain: aircraft */
  readonly traffic: Lines
  /** and the fence's exclusions, over the traffic behind them */
  readonly walls: Walls
  /** over it: the mission, then what belongs to the vehicle */
  readonly plan: Lines
  readonly lines: Lines
  readonly markers: Quads
  readonly home: Quads
  readonly beacons: Quads
  readonly #camera = new Camera()
  readonly #tiles = new Map<TerrainTile, Mesh>()
  readonly #ground = material(S.terrainVertex, S.terrainFragment, { map: null, fog: new Vector2(), fogColor: new Vector3(), texelAngle: 0, fadeFrom: FADE_FROM_PIXELS, tone: new Vector3(0, 1, 1) })
  readonly #sky = material(S.skyVertex, S.skyFragment, { right: new Vector3(), up: new Vector3(), forward: new Vector3(), top: new Vector3(), horizon: new Vector3() }, { depthTest: false, depthWrite: false })
  readonly #grid = material(S.sheetVertex, S.gridFragment, { halfSize: 1, z: 0, origin: new Vector2(), fade: new Vector2(), horizon: new Vector3() }, { depthTest: false, depthWrite: false })
  readonly #cloud = material(S.sheetVertex, S.cloudFragment, {
    map: null, halfSize: 1, z: 0, scale: new Vector2(), offset: new Vector2(), detailFactor: 1, detailOffset: new Vector2(), detailWeight: DETAIL_WEIGHT, weatherFactor: WEATHER_SCALE, weatherOffset: new Vector2(),
    weatherStrength: WEATHER_STRENGTH, coverage: 0, softness: 0, opacity: 0, fade: new Vector2(), fog: new Vector2(), fogColor: new Vector3(),
  }, { depthWrite: false })
  readonly #line = material(S.lineVertex, S.colorFragment, { viewport: new Vector2(), near: OVERLAY_NEAR })
  readonly #wall = material(S.wallVertex, S.colorFragment, {}, { depthWrite: false })
  readonly #quad: RawShaderMaterial
  readonly #homeQuad: RawShaderMaterial
  readonly #model = material(S.modelVertex, S.colorFragment, { base: new Vector4() })
  /** fills in the depth of a model that is see-through, so that only its outside shows */
  readonly #depthOnly = material(S.modelVertex, S.colorFragment, { base: new Vector4() }, { colorWrite: false })
  readonly #sheet = new BufferGeometry()
  readonly #back: Scene
  readonly #terrain = scene()
  readonly #traffic: Scene
  readonly #walls: Scene
  readonly #clouds: { mesh: Mesh; layer: number }[]
  readonly #cloudScene: Scene
  readonly #mission: Scene
  readonly #models = scene()
  readonly #own = scene()
  readonly #modelPool: Mesh[] = []
  #density: Float32Array | undefined
  #coverages: { density: number; values: number[] } | undefined
  #frame: FrameView | undefined

  /** `onChange`: something has loaded that a frame shows */
  constructor(canvas: HTMLCanvasElement, ring: string, onChange: () => void) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' })
    this.renderer.autoClear = false
    this.renderer.sortObjects = false
    this.atlas = new Atlas(ring, onChange)
    const quads = { depthWrite: false, blendSrc: OneFactor }
    this.#quad = material(S.quadVertex, S.quadFragment, { map: this.atlas.texture }, quads)
    this.#homeQuad = material(S.quadVertex, S.quadFragment, { map: this.atlas.texture }, { ...quads, depthTest: false })
    this.traffic = new Lines(this.#line)
    this.walls = new Walls(this.#wall)
    this.plan = new Lines(this.#line)
    this.lines = new Lines(this.#line)
    this.markers = new Quads(this.#quad, this.atlas)
    this.home = new Quads(this.#homeQuad, this.atlas)
    this.beacons = new Quads(this.#quad, this.atlas)
    this.#sheet.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3))
    this.#sheet.setIndex([0, 1, 2, 2, 1, 3])
    const sheet = (m: RawShaderMaterial) => still(new Mesh(this.#sheet, m))
    this.#back = scene(sheet(this.#sky), sheet(this.#grid))
    this.#traffic = scene(still(this.traffic.mesh))
    this.#walls = scene(still(this.walls.mesh))
    // the highest first, so that the nearer blend over them
    this.#clouds = CLOUD_LAYERS.map((_, layer) => ({ layer, mesh: sheet(this.#cloud) })).reverse()
    for (const c of this.#clouds) c.mesh.onBeforeRender = sets(this.#cloud, (u) => this.#cloudLayer(u, c.layer))
    this.#cloudScene = scene(...this.#clouds.map((c) => c.mesh))
    this.#mission = scene(still(this.plan.mesh), still(this.markers.mesh), still(this.home.mesh), still(this.lines.mesh))
    this.#own.add(still(this.beacons.mesh))
    this.#camera.matrixWorldAutoUpdate = false
  }

  resize(width: number, height: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    ;(this.#line.uniforms['viewport']!.value as Vector2).set(width * ratio, height * ratio)
  }

  /** The theme's tone for the pictures on the ground, and for nothing else. */
  tone(saturation: number, contrast: number, brightness: number): void {
    ;(this.#ground.uniforms['tone']!.value as Vector3).set(...S.toneFactors(saturation, contrast, brightness))
  }

  upload(tile: TerrainTile, mesh: TileMesh, image: ImageBitmap | undefined): number {
    let m = this.#tiles.get(tile)
    if (!m && !image) return 0
    if (!m) {
      m = still(new Mesh(new BufferGeometry(), this.#ground))
      this.#tiles.set(tile, m)
      m.onBeforeRender = sets(this.#ground, (u) => {
        u['map']!.value = m!.userData['map'] as Texture
        u['texelAngle']!.value = tile.fadesOut ? tileMeters(centerLat(tile.id), tile.id.z) / TILE_SIZE / this.#pixelAngle : 0
      })
    }
    let index = indices.get(mesh.gridN)
    if (!index) indices.set(mesh.gridN, (index = new BufferAttribute(buildIndices(mesh.gridN), 1)))
    const buffer = new InterleavedBuffer(mesh.vertices, FLOATS)
    const g = new BufferGeometry()
    g.setIndex(index)
    g.setAttribute('position', new InterleavedBufferAttribute(buffer, 3, 0))
    g.setAttribute('uv', new InterleavedBufferAttribute(buffer, 2, 3))
    // the index is shared between tiles, and three would free it with the first geometry that goes
    m.geometry.setIndex(null).dispose()
    m.geometry = g
    if (image) {
      this.#freePicture(m)
      const t = Object.assign(new Texture(image), {
        flipY: false, colorSpace: NoColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
        needsUpdate: true,
      })
      this.renderer.initTexture(t)
      m.userData['map'] = t
      m.userData['bytes'] = Math.round((image.width * image.height * 4 * 4) / 3)
      // it is on the card now
      image.close()
    }
    return (m.userData['bytes'] as number) + mesh.vertices.byteLength
  }
  #freePicture(m: Mesh): void {
    ;(m.userData['map'] as Texture | undefined)?.dispose()
  }
  release(tile: TerrainTile): void {
    const m = this.#tiles.get(tile)
    if (!m) return
    this.#freePicture(m)
    m.geometry.setIndex(null).dispose()
    this.#tiles.delete(tile)
  }

  get #pixelAngle(): number {
    return (2 * this.#frame!.tan[1]) / this.renderer.domElement.height
  }

  /** TP CloudRenderer.Draw */
  #cloudLayer(u: Record<string, IUniform>, i: number): void {
    const f = this.#frame!
    const { base, time } = f.clouds!
    const l = CLOUD_LAYERS[i]!
    const e = f.originE + f.eye.x
    const n = f.originN + f.eye.y
    const set = (name: string, x: number, y: number) => (u[name]!.value as Vector2).set(x, y)
    const detail = 1 / l.detail
    const at = (drift: number, k: number): [number, number] => [wrap(((e - l.windX * time * drift) / l.scaleX) * k), wrap(((n - l.windY * time * drift) / l.scaleY) * k)]
    u['halfSize']!.value = f.radius * CLOUD_FADE.end
    u['z']!.value = base + l.height - f.eye.z
    set('scale', 1 / l.scaleX, 1 / l.scaleY)
    set('offset', ...at(1, 1))
    u['detailFactor']!.value = detail
    set('detailOffset', ...at(DETAIL_DRIFT, detail))
    set('weatherOffset', ...at(WEATHER_DRIFT, WEATHER_SCALE))
    u['coverage']!.value = this.#coverages!.values[i]!
    u['softness']!.value = l.softness
    u['opacity']!.value = l.opacity
  }
  #prepareClouds(f: FrameView): boolean {
    if (!f.clouds || f.clouds.density <= 0) return false
    if (!this.#density) {
      this.#density = cloudTexture(CLOUD_TEXTURE, CLOUD_SEED)
      this.#cloud.uniforms['map']!.value = Object.assign(new DataTexture(Uint8Array.from(this.#density, (v) => Math.round(v * 255)), CLOUD_TEXTURE, CLOUD_TEXTURE, RedFormat, UnsignedByteType), {
        wrapS: RepeatWrapping, wrapT: RepeatWrapping, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4, needsUpdate: true,
      })
    }
    if (this.#coverages?.density !== f.clouds.density) this.#coverages = { density: f.clouds.density, values: cloudCoverages(this.#density, CLOUD_TEXTURE, f.clouds.density) }
    for (const c of this.#clouds) c.mesh.visible = f.clouds.base + CLOUD_LAYERS[c.layer]!.height >= f.eye.z
    return true
  }

  #modelMesh(i: number, d: ModelDraw): Mesh {
    const m = (this.#modelPool[i] ??= still(new Mesh(d.model, this.#model)))
    m.geometry = d.model
    m.matrixWorld.fromArray(d.matrix)
    return m
  }
  /** `models`: the followed vehicle's first, then the others', whose rings are over them */
  #placeModels(models: readonly ModelDraw[]): void {
    let i = 0
    const own: Mesh[] = []
    for (const d of models) {
      for (const m of d.opacity < 1 ? [this.#depthOnly, this.#model] : [this.#model]) {
        const mesh = this.#modelMesh(i++, d)
        mesh.material = m
        mesh.onBeforeRender = sets(m, (u) => (u['base']!.value as Vector4).set(...d.color, d.opacity))
        own.push(mesh)
      }
    }
    this.#models.children = own
  }

  render(f: FrameView): void {
    this.#frame = f
    const r = this.renderer
    const cam = this.#camera
    const { start, end } = fogRange(f.radius)
    const { top, horizon } = f.sky
    const skyU = this.#sky.uniforms
    const vec = (v: IUniform, p: Vec3, k = 1) => (v.value as Vector3).set(p.x * k, p.y * k, p.z * k)
    vec(skyU['right']!, f.right, f.tan[0])
    vec(skyU['up']!, f.up, f.tan[1])
    vec(skyU['forward']!, f.forward)
    ;(skyU['top']!.value as Vector3).set(...top)
    ;(skyU['horizon']!.value as Vector3).set(...horizon)
    const gridU = this.#grid.uniforms
    const floor = this.#back.children[1]!
    floor.visible = f.tree.hasGaps
    if (floor.visible) {
      const half = f.radius * 0.5
      gridU['halfSize']!.value = half
      gridU['z']!.value = f.ground - 3 - f.eye.z
      ;(gridU['origin']!.value as Vector2).set((f.originE + f.eye.x) % 1000, (f.originN + f.eye.y) % 1000)
      ;(gridU['fade']!.value as Vector2).set(f.radius * 0.08, half)
      ;(gridU['horizon']!.value as Vector3).set(...horizon)
    }
    for (const u of [this.#ground.uniforms, this.#cloud.uniforms]) {
      ;(u['fog']!.value as Vector2).set(start, end)
      ;(u['fogColor']!.value as Vector3).set(...horizon)
    }
    ;(this.#cloud.uniforms['fade']!.value as Vector2).set(f.radius * CLOUD_FADE.start, f.radius * CLOUD_FADE.end)

    // skirts would show through tiles that are fading
    const skirts = !f.tree.hasFades
    this.#terrain.children = f.tree.draw.flatMap((tile) => {
      const m = this.#tiles.get(tile)
      if (!m) return []
      m.matrixWorld.makeTranslation(tile.originE - f.originE - f.eye.x, tile.originN - f.originN - f.eye.y, -f.eye.z)
      m.geometry.setDrawRange(0, skirts ? Infinity : surfaceIndexCount(tile.gridN))
      return [m]
    })

    cam.matrixWorldInverse.fromArray(f.view)
    const project = (p: Mat4, near: number) => {
      cam.projectionMatrix.fromArray(p)
      this.#line.uniforms['near']!.value = near
    }
    project(f.terrainProjection, f.near)
    r.setClearColor(0, 1)
    r.clear()
    r.render(this.#back, cam)
    r.render(this.#terrain, cam)
    if (this.traffic.mesh.visible) r.render(this.#traffic, cam)
    if (this.walls.mesh.visible) {
      this.walls.place(f.eye)
      r.render(this.#walls, cam)
    }
    if (this.#prepareClouds(f)) r.render(this.#cloudScene, cam)
    r.clearDepth()
    project(f.overlayProjection, OVERLAY_NEAR)
    r.render(this.#mission, cam)
    this.#placeModels(f.models)
    r.render(this.#models, cam)
    if (this.beacons.mesh.visible) r.render(this.#own, cam)
  }

  dispose(): void {
    for (const tile of [...this.#tiles.keys()]) this.release(tile)
    for (const b of [this.traffic, this.walls, this.plan, this.lines, this.markers, this.home, this.beacons]) b.dispose()
    for (const m of [this.#ground, this.#sky, this.#grid, this.#cloud, this.#line, this.#wall, this.#quad, this.#homeQuad, this.#model, this.#depthOnly]) m.dispose()
    ;(this.#cloud.uniforms['map']!.value as Texture | null)?.dispose()
    this.#sheet.dispose()
    this.atlas.texture.dispose()
    this.renderer.dispose()
    // else the context lives until the canvas is collected, and there are only sixteen
    this.renderer.forceContextLoss()
  }
}
