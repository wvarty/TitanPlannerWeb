/**
 * The vehicles as models at their height, from whatever side the map is looked at, and the aircraft around in the views from
 * the side. TP Map3D.Vehicles.cs, VehicleOverlay.DrawModel and Overlays/AdsbOverlay.cs: a model for each type or the person's
 * own STL file, the selected vehicle in the chosen color, the others half transparent; an aircraft red near the vehicle,
 * then yellow, then green, and gray on the ground. The aircraft are drawn by MapLibre in its own picture, so the ground hides
 * what is behind it. The vehicles are drawn with the same camera in a picture of their own over the map's markers, which
 * are over MapLibre's: a vehicle is never under a waypoint, nor behind a hill. From afar a model is as large as the 2D map's
 * picture of it was, so that it can be found.
 */
import { useEffect, useRef } from 'react'
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import { BufferAttribute, BufferGeometry, Camera, CanvasTexture, DoubleSide, GLSL3, LinearFilter, LinearMipmapLinearFilter, Matrix3, Matrix4, Mesh, RawShaderMaterial, Scene, Vector2, Vector3, Vector4, WebGLRenderer } from 'three'
import { multiply, type Mat4 } from '@tgcs/core/map3d/matrix.ts'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import { trafficColor } from '@tgcs/core/map3d/traffic.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { predict } from '@tgcs/core/outputs/adsb/index.ts'
import { readColor } from '@tgcs/core/theme/color.ts'
import { toast } from '../components/index.ts'
import { MapSources, modelUrl } from '../map3d/sources.ts'
import { defaults, useMap3D } from '../map3d/settings.ts'
import { useSceneVehicles } from '../map3d/vehicles.ts'
import { isTouch } from '../stores/form.ts'
import { desktop, fastRef, readField, readParam, readSetting, useSelectedKey } from '../stores/index.ts'
import { token } from '../theme/tokens.ts'
import { SIZE, spritePicture, spriteSolid } from './airspace/sprites.ts'
import { planeColor, sprite, useTraffic } from './airspace/traffic.ts'
import { cameraEye, pixelsPerMeter } from './camera.ts'
import { useMap } from './MapView.tsx'
import { posesOf, type Pose } from './poses.ts'
import { rendererOf, sceneOf, type Line3 } from './scene3d.ts'
import { lineColors, useFlatVehicles } from './VehicleLayer.tsx'

const RAD = Math.PI / 180
/** TP's setting for how long the vehicle's lines are, in pixels, and what it is until it is changed: by the maintainer 300, where TP has 500 */
export const LENGTH = 'GMapMarkerBase_length', LINES = 300
/** the least a vehicle's model is on the screen, in pixels: what it is from above and from far, its own size taking over near it */
export const LEAST = 88
/** the same on this device: three quarters of it on a phone and a tablet, whose maps are small */
export const leastNow = (): number => (isTouch() ? LEAST * 0.75 : LEAST)
const vertex = `precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 place;
uniform mat3 turn;
uniform vec4 base;
out vec4 vColor;
// TP Rendering/Shaders.cs: lit in the world's directions, so that the shading stays put as it turns
const vec3 light = vec3(0.39801, 0.597022, 0.696526);
void main() {
  vec3 n = normalize(turn * normal);
  vColor = vec4(base.rgb * min(1.0, 0.3 + 0.7 * max(dot(n, light), 0.0)), base.a);
  gl_Position = place * vec4(position, 1.0);
}`
const fragment = `precision highp float;
in vec4 vColor;
out vec4 color;
void main() {
  color = vColor;
}`

const rot = (axis: 'x' | 'y' | 'z', deg: number): Mat4 => {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD)
  return axis === 'x' ? [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1] : axis === 'y' ? [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1] : [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}
/** The model's own axes to east, north and up: turned nose up, rolled, pitched and turned to its heading. TP VehicleOverlay.DrawModel. */
export const turned = ({ roll, pitch, yaw, noseUp }: Pose['model']): Mat4 => [rot('z', -yaw), rot('x', pitch), rot('y', roll), rot('x', noseUp)].reduce(multiply)

let sources: MapSources | undefined

/**
 * An aircraft around, in the views from the side: a ball of light in its color, white at its heart and glowing out, in a
 * circle of that color, square to the camera. TP's 3D map has the circle (Overlays/AdsbOverlay.cs); the ball is the
 * maintainer's.
 */
const glowVertex = `precision highp float;
in vec3 position;
uniform mat4 place;
uniform vec2 size;
out vec2 vAt;
void main() {
  vec4 middle = place * vec4(0.0, 0.0, 0.0, 1.0);
  vAt = position.xy;
  gl_Position = vec4(middle.xy + position.xy * size * middle.w, middle.z, middle.w);
}`
const glowFragment = `precision highp float;
in vec2 vAt;
uniform vec3 tint;
uniform float strength;
out vec4 color;
void main() {
  float r = length(vAt);
  if (r > 1.0) discard;
  float ring = 1.0 - smoothstep(0.0, 0.035, abs(r - 0.93));
  float heart = exp(-r * r * 42.0);
  float bloom = exp(-r * r * 6.0) * 0.6 + exp(-r * r * 1.6) * 0.14;
  float alpha = clamp(max(ring * 0.9, heart + bloom), 0.0, 1.0);
  color = vec4(mix(tint, vec3(1.0), clamp(heart * 0.85 + bloom * 0.15, 0.0, 1.0)), alpha * strength);
}`
/**
 * An aircraft by its category: TP's picture of it on the 2D map (GMapMarkerADSBPlane) as a low solid with that picture on it
 * (airspace/sprites.ts), level at the aircraft's height and turned to where it heads. From above it is the picture as it
 * was, lit a little at its edges; from the side it has a body.
 */
const sheetVertex = `precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
uniform mat4 place;
uniform mat3 turn;
out vec2 vUv;
out float vLight;
const vec3 light = vec3(0.39801, 0.597022, 0.696526);
void main() {
  vUv = uv;
  // what faces up is as the picture is
  vLight = min(1.0, 0.82 + 0.26 * max(dot(normalize(turn * normal), light), 0.0));
  gl_Position = place * vec4(position, 1.0);
}`
const sheetFragment = `precision highp float;
in vec2 vUv;
in float vLight;
uniform sampler2D map;
uniform float opacity;
out vec4 color;
void main() {
  vec4 c = texture(map, vUv);
  if (c.a < 0.5) discard;
  color = vec4(c.rgb * vLight, opacity);
}`
/**
 * An aircraft's own shape is there up to this tilt, in degrees, and past it only its light is. It comes and goes over this
 * long, in ms, once the tilt has gone over that line or back: by the clock, and not by how far the map is tilted.
 */
const SHAPE_TO = 65, SHAPE_MS = 350
/** half an aircraft's picture is no smaller than this in the air, in meters */
const SHEET_REAL = 30
/** an aircraft's circle is TP's ADSB Size across, a fifth of it on the ground, and no smaller than this on the screen, in pixels */
const ADSB_SIZE = 500, LEAST_GLOW = 26
/** and no larger than this share of the picture's height */
const MOST_GLOW = 0.11
/** from above there is none, and it is all there from this tilt on, in degrees: it grows as the map is tilted and goes as it is leveled */
const GLOW_FROM = 30
interface Glow { lat: number; lng: number; alt: number; color: readonly number[]; radius: number; away: number; picture: HTMLCanvasElement | undefined; name: string; key: string; heading: number; scale: number }

export interface ModelOptions { scale: number; color: string; stlPath: string; selected: string | undefined; hide: string | undefined; flat: boolean }
interface Drawn { lat: number; lng: number; alt: number; turn: Mat4; geometry: BufferGeometry; color: readonly number[]; opacity: number; /** to a meter of the model's own, and the least it is on the screen */ k: number; least: number }

class Models implements CustomLayerInterface {
  readonly id = 'vehicle-models'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  /** the vehicles, which have a picture of their own over the map's markers */
  readonly #vehicles = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #over: HTMLCanvasElement
  #above: WebGLRenderer | undefined
  readonly #camera = new Camera()
  readonly #pool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #geometries = new Map<string, BufferGeometry | 'loading'>()
  readonly #glowPool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #sheetPool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #textures = new Map<string, CanvasTexture>()
  readonly #solids = new Map<string, BufferGeometry>()
  /** how much of the aircraft's shapes is there, 0 to 1, and when that was */
  #shapes = { level: 1, at: 0 }
  #square: BufferGeometry | undefined
  #gone = false
  options: ModelOptions = { scale: defaults.scale, color: defaults.color, stlPath: '', selected: undefined, hide: undefined, flat: false }

  /** `over`: a canvas over the map and its markers, as large as the map */
  constructor(map: GlMap, over: HTMLCanvasElement) {
    this.#map = map
    this.#over = over
  }
  onRemove(): void {
    this.#gone = true
    this.#above?.dispose()
    this.#above?.forceContextLoss()
    for (const g of new Set(this.#geometries.values())) if (g !== 'loading') g.dispose()
    for (const m of [...this.#pool, ...this.#glowPool, ...this.#sheetPool]) m.material.dispose()
    for (const t of this.#textures.values()) t.dispose()
    for (const g of this.#solids.values()) g.dispose()
    this.#square?.dispose()
  }
  #geometry(name: ModelName): BufferGeometry | undefined {
    const { stlPath } = this.options
    const key = stlPath ? `file:${stlPath}` : name
    const have = this.#geometries.get(key)
    if (have) return have === 'loading' ? undefined : have
    this.#geometries.set(key, 'loading')
    sources ??= new MapSources()
    const from = sources
    const load = stlPath ? desktop.call('file.read', { path: stlPath }).then(({ data }) => from.model({ data })) : from.model({ url: modelUrl(name) })
    const keep = (g: BufferGeometry) => {
      if (this.#gone) return g.dispose()
      g.computeBoundingBox()
      this.#geometries.set(key, g)
      this.#map.triggerRepaint()
    }
    load.then(keep, (e: unknown) => {
      if (this.#gone) return
      toast({ key: 'map3d-model', title: 'The 3D model could not be loaded', text: e instanceof Error ? e.message : String(e), tone: 'caution' })
      // TP goes on with the type's own when the file can't be used
      if (stlPath) void from.model({ url: modelUrl(name) }).then(keep)
    })
    return undefined
  }
  #mesh(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#pool[i]
    if (!m) {
      const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, side: DoubleSide, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, base: { value: new Vector4() } } })
      m = this.#pool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, material), { matrixAutoUpdate: false, frustumCulled: false })
    }
    return m
  }
  /** The vehicles, the selected one last and so over the others, then the aircraft around. */
  #list(): Drawn[] {
    const poses = posesOf(this.#map)
    const { scale, selected, hide, flat } = this.options
    const color = (readColor(this.options.color) ?? [255, 0, 0]).map((v) => v / 255)
    const out: Drawn[] = []
    // TP's InactiveDisplayStyle: the others as the selected one, at half opacity, or not there
    const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
    for (const p of flat ? [] : poses.all().sort((a, b) => Number(a.key === selected) - Number(b.key === selected))) {
      const own = p.key === selected
      if (!own && others === 'Hidden') continue
      const geometry = this.#geometry(p.name)
      if (!geometry) continue
      const box = geometry.boundingBox!
      const span = (Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) * scale) / 1000
      poses.spans.set(p.key, span)
      // The one that is looked from would be all around the eye: it goes as the camera comes to it, whole from a length of
      // its own outside its bounds and gone within them, and comes back the same way
      let seen = 1
      if (p.key === hide) {
        const eye = cameraEye(this.#map)
        const far = Math.hypot((p.lat - eye.lat) * 111_320, (p.lng - eye.lng) * 111_320 * Math.cos(p.lat * RAD), p.alt - eye.alt)
        seen = Math.min(1, Math.max(0, (far - span / 2) / span))
        if (seen <= 0) continue
      }
      out.push({ lat: p.lat, lng: p.lng, alt: p.alt, turn: turned(p.model), geometry, color, opacity: (own || others === 'Normal' ? 1 : 0.5) * seen, k: scale / 1000, least: leastNow() })
    }
    return out
  }
  /** The aircraft around, the farthest first. */
  #traffic(): Glow[] {
    const now = Date.now()
    // how far each is from the selected vehicle, or from the middle of the map without one: what TP's 3D map colors it by
    const mine = fastRef(this.options.selected ?? '').current, middle = this.#map.getCenter()
    const from = mine && (mine.lat !== 0 || mine.lng !== 0) ? { lat: mine.lat, lng: mine.lng } : { lat: middle.lat, lng: middle.lng }
    return useTraffic.getState().planes.filter((p) => p.obstacle === undefined).map((p) => {
      const at = predict(p, now), ground = this.#map.queryTerrainElevation([at.lng, at.lat]), away = distanceOf(from, at)
      const { name, scale } = sprite(p.category), tint = planeColor(p)
      return {
        lat: at.lat, lng: at.lng, alt: Math.max(at.alt, (ground ?? at.alt) + 10), color: trafficColor(away, p.onGround), radius: ADSB_SIZE / 2 / (p.onGround ? 5 : 1), away,
        picture: spritePicture(name, tint), name, key: `${name} ${tint}`, heading: p.trackKnown ? p.heading : 0, scale,
      }
    }).sort((a, b) => b.away - a.away)
  }
  #sheet(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#sheetPool[i]
    if (!m) {
      // among what is seen through, so that it is drawn after the lights, and over its own: it hides what is behind it all the same
      const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: sheetVertex, fragmentShader: sheetFragment, side: DoubleSide, transparent: true, depthWrite: true, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, map: { value: null }, opacity: { value: 1 } } })
      m = this.#sheetPool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, material), { matrixAutoUpdate: false, frustumCulled: false, renderOrder: 2 })
    }
    return m
  }
  /** The solid of a category's picture; none until the picture has loaded. */
  #solid(name: string): BufferGeometry | undefined {
    let g = this.#solids.get(name)
    if (g) return g
    const solid = spriteSolid(name)
    if (!solid) return undefined
    g = new BufferGeometry().setAttribute('position', new BufferAttribute(solid.position, 3)).setAttribute('normal', new BufferAttribute(solid.normal, 3)).setAttribute('uv', new BufferAttribute(solid.uv, 2))
    g.setIndex(new BufferAttribute(solid.index, 1))
    this.#solids.set(name, g)
    return g
  }
  #texture(key: string, picture: HTMLCanvasElement): CanvasTexture {
    let t = this.#textures.get(key)
    if (!t) this.#textures.set(key, (t = Object.assign(new CanvasTexture(picture), { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4 })))
    return t
  }
  #glow(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#glowPool[i]
    if (!m) {
      this.#square ??= new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)).setIndex([0, 1, 2, 2, 1, 3])
      const material = new RawShaderMaterial({
        glslVersion: GLSL3, vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, depthWrite: false, side: DoubleSide,
        uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2() }, tint: { value: new Vector3() }, strength: { value: 1 } },
      })
      m = this.#glowPool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(this.#square, material), { matrixAutoUpdate: false, frustumCulled: false, renderOrder: 1 })
    }
    return m
  }
  /** The vehicles into their own picture, which is as many pixels as the map's and is drawn in the same frame, with its camera. */
  #drawOver(vehicles: Mesh[], width: number, height: number): void {
    // nothing was ever there: no picture is made for it
    if (!vehicles.length && !this.#above) return
    try {
      const r = (this.#above ??= Object.assign(new WebGLRenderer({ canvas: this.#over, ...overOptions }), { autoClear: true }))
      if (this.#over.width !== width || this.#over.height !== height) r.setSize(width, height, false)
      this.#vehicles.children = vehicles
      r.render(this.#vehicles, this.#camera)
    } catch { /* no second picture on this computer: the vehicles are not drawn rather than the map not at all */ }
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    const main = Array.from(args.defaultProjectionData.mainMatrix)
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
    const shown: Mesh[] = [], vehicles: Mesh[] = []
    for (const d of this.#list()) {
      const at = MercatorCoordinate.fromLngLat([d.lng, d.lat], d.alt)
      const meter = at.meterInMercatorCoordinateUnits()
      // east, north and up in meters to the map's own, which has south for more
      const world = multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1])
      const each = pixels(world, 1, width, height) / window.devicePixelRatio
      if (!(each > 0)) continue
      const box = d.geometry.boundingBox!, span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)
      const k = Math.max(d.k, d.least / (each * span))
      const mesh = this.#mesh(vehicles.length)
      const { place, turn, base } = mesh.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; base: { value: Vector4 } }
      place.value.fromArray(multiply(world, multiply(d.turn, [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1])))
      turn.value.set(d.turn[0]!, d.turn[4]!, d.turn[8]!, d.turn[1]!, d.turn[5]!, d.turn[9]!, d.turn[2]!, d.turn[6]!, d.turn[10]!)
      base.value.set(d.color[0]!, d.color[1]!, d.color[2]!, d.opacity)
      mesh.material.transparent = d.opacity < 1
      mesh.geometry = d.geometry
      vehicles.push(mesh)
    }
    this.#drawOver(vehicles, width, height)
    // 0 from above to 1 at a tilt, slow at both ends
    const tilt = Math.min(1, Math.max(0, this.#map.getPitch() / GLOW_FROM)), grown = tilt * tilt * (3 - 2 * tilt)
    // the aircraft's shapes go once the tilt is past the line, and come back once it is under it again
    const clock = performance.now(), want = this.#map.getPitch() <= SHAPE_TO ? 1 : 0, by = this.#shapes.at ? Math.min(0.15, (clock - this.#shapes.at) / SHAPE_MS) : 1
    this.#shapes = { level: want > this.#shapes.level ? Math.min(1, this.#shapes.level + by) : Math.max(0, this.#shapes.level - by), at: clock }
    const shape = this.#shapes.level
    if (shape !== want) this.#map.triggerRepaint()
    const traffic = this.#traffic(), sheets: Mesh[] = []
    let glows = 0
    traffic.forEach((g, i) => {
      const at = MercatorCoordinate.fromLngLat([g.lng, g.lat], g.alt)
      const meter = at.meterInMercatorCoordinateUnits()
      const world = multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1])
      // itself: as large as its picture on the 2D map from afar, and its own size up close
      const solid = shape > 0 && g.picture && world[15]! > args.nearZ ? this.#solid(g.name) : undefined
      if (solid && g.picture) {
        const half = Math.max(SHEET_REAL * g.scale * 2, (SIZE * g.scale) / 2 / pixelsPerMeter(this.#map, g)), heads = rot('z', -g.heading)
        const sheet = this.#sheet(i), u = sheet.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; map: { value: CanvasTexture | null }; opacity: { value: number } }
        u.opacity.value = shape
        u.place.value.fromArray(multiply(world, multiply(heads, [half, 0, 0, 0, 0, half, 0, 0, 0, 0, half, 0, 0, 0, 0, 1])))
        u.turn.value.set(heads[0]!, heads[4]!, heads[8]!, heads[1]!, heads[5]!, heads[9]!, heads[2]!, heads[6]!, heads[10]!)
        u.map.value = this.#texture(g.key, g.picture)
        sheet.geometry = solid
        sheets.push(sheet)
      }
      // its light, in the views from the side
      if (grown <= 0) return
      // Not one beside or behind the camera: there a meter is ever more pixels, and its light would fill the picture from
      // outside it, on and off as the camera turns
      const depth = world[15]!
      if (!(depth > args.nearZ * 2)) return
      const each = pixels(world, 1, width, height)
      if (!(each > 0)) return
      const mesh = this.#glow(glows++)
      const { place, size, tint, strength } = mesh.material.uniforms as { place: { value: Matrix4 }; size: { value: Vector2 }; tint: { value: Vector3 }; strength: { value: number } }
      // as wide on the screen as its circle is at its distance: no smaller than can be found, and no larger than a part of the picture
      const radius = Math.min(Math.max(g.radius * each, LEAST_GLOW * window.devicePixelRatio), MOST_GLOW * height) * (0.5 + 0.5 * grown)
      strength.value = grown
      place.value.fromArray(world)
      size.value.set((radius * 2) / width, (radius * 2) / height)
      tint.value.set(g.color[0]!, g.color[1]!, g.color[2]!)
      shown.push(mesh)
    })
    shown.push(...sheets)
    this.#scene.children = shown
    if (shown.length) rendererOf(this.#map, gl).render(this.#scene, this.#camera)
  }
}
/** The picture over the map's markers has no ground in it: nothing is in front of a vehicle but another. */
const overOptions = { alpha: true, antialias: true, premultipliedAlpha: true } as const
/** How large a length of `meters` at a place is on the screen at most, in the picture's pixels; 0 behind the eye. */
function pixels(world: Mat4, meters: number, width: number, height: number): number {
  const to = (x: number, y: number, z: number) => {
    const w = world[3]! * x + world[7]! * y + world[11]! * z + world[15]!
    return w <= 0 ? undefined : { x: (((world[0]! * x + world[4]! * y + world[8]! * z + world[12]!) / w) * width) / 2, y: (((world[1]! * x + world[5]! * y + world[9]! * z + world[13]!) / w) * height) / 2 }
  }
  const from = to(0, 0, 0)
  if (!from) return 0
  return Math.max(0, ...[to(meters, 0, 0), to(0, meters, 0), to(0, 0, meters)].map((p) => (p ? Math.hypot(p.x - from.x, p.y - from.y) : 0)))
}

const away = (from: { lat: number; lng: number }, bearing: number, meters: number) =>
  ({ lat: from.lat + (Math.cos(bearing * RAD) * meters) / 111_320, lng: from.lng + (Math.sin(bearing * RAD) * meters) / (111_320 * Math.cos(from.lat * RAD)) })
/**
 * The selected vehicle's lines at its height: where it points, where it steers, where it goes over the ground and to its
 * target, and the turn it is in, by the 2D map's settings and in its colors and length. TP GMapMarkerBase, and Map3D's
 * Overlays for the same in 3D.
 */
function vehicleLines(map: GlMap, p: Pose): Line3[] {
  const f = fastRef(p.key).current
  if (!f) return []
  // as long on the screen as the 2D map's, by how far the vehicle is from the camera: not by where points near it are drawn,
  // which are behind a camera that is close
  const reach = Math.min(50_000, Math.max(5, readSetting(LENGTH, LINES) / pixelsPerMeter(map, p)))
  const on = (key: string) => readSetting(`GMapMarkerBase_${key}`, true)
  const line = (deg: number, name: keyof typeof lineColors): Line3 =>
    ({ path: [p, { ...away(p, deg, reach / 2), alt: p.alt }, { ...away(p, deg, reach), alt: p.alt }], color: token(lineColors[name]), width: 2, fade: true })
  const lines: Line3[] = []
  if (on('DisplayHeading')) lines.push(line(p.yaw, 'heading'))
  if (on('DisplayNavBearing')) lines.push(line(f.nav_bearing, 'bearing'))
  if (on('DisplayCOG') && f.groundspeed > 0) lines.push(line(f.groundcourse, 'course'))
  if (on('DisplayTarget')) lines.push(line(f.target_bearing, 'target'))
  // where the present turn leads over the next 100 m
  const r = readField('radius', p.key) ?? 0
  if (on('DisplayRadius') && Math.abs(r) >= 1 && 100 / Math.abs(r) / RAD >= 1) {
    const side = Math.sign(r), center = away(p, f.groundcourse + 90 * side, Math.abs(r)), sweep = Math.min(360, 100 / Math.abs(r) / RAD)
    lines.push({ path: Array.from({ length: 25 }, (_, i) => ({ ...away(center, f.groundcourse - 90 * side + (side * sweep * i) / 24, Math.abs(r)), alt: p.alt })), color: token(lineColors.radius), width: 2 })
  }
  return lines
}
/** How near the vehicle lets others come, where it avoids them: warned of and then flown away from. Rings about it at its height. */
function avoidRings(map: GlMap, p: Pose): Line3[] {
  const each = pixelsPerMeter(map, p)
  return ([['AVD_W_DIST_XY', 'map.vehicle.avoidWarn'], ['AVD_F_DIST_XY', 'map.vehicle.avoidFail']] as const).flatMap(([name, color]) => {
    const m = readParam(name, p.key)?.value ?? 0
    return m > 0 && m * each >= 20 ? [{ path: Array.from({ length: 49 }, (_, i) => ({ ...away(p, i * 7.5, m), alt: p.alt })), color: token(color), width: 1.5 }] : []
  })
}

/** `hide`: the vehicle that is looked from: its model fades out as the camera comes to it, and its lines are not drawn. */
export function ModelLayer({ hide }: { hide?: string | undefined }) {
  const map = useMap()
  const over = useRef<HTMLCanvasElement>(null)
  const scenes = useSceneVehicles()
  const { scale, color, stlPath } = useMap3D()
  const selected = useSelectedKey()
  const flat = useFlatVehicles()
  const layer = useRef<Models>(undefined)
  useEffect(() => {
    const l = new Models(map, over.current!)
    layer.current = l
    map.addLayer(l)
    return () => {
      layer.current = undefined
      // the map may have been removed first
      try { map.removeLayer(l.id) } catch { /* gone */ }
    }
  }, [map])
  useEffect(() => { posesOf(map).scenes = scenes }, [map, scenes])
  useEffect(() => {
    if (layer.current) layer.current.options = { scale, color, stlPath, selected, hide, flat }
    map.triggerRepaint()
  }, [map, scale, color, stlPath, selected, hide, flat])
  // Their lines, with every frame as they move: the selected one's, and the others' where they are drawn as it is (TP's
  // InactiveDisplayStyle Normal); not of the one looked from, whose view they would cross
  useEffect(() => {
    const poses = posesOf(map), scene = sceneOf(map)
    let was = ''
    const off = poses.use(() => {
      const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
      const lines = poses.all().filter((p) => p.key !== hide && (p.key === selected || others !== 'Hidden'))
        .flatMap((p) => [...(p.key === selected || others === 'Normal' ? vehicleLines(map, p) : []), ...avoidRings(map, p)])
      // what has not moved is not made again
      const now = JSON.stringify(lines)
      if (now === was) return
      was = now
      scene.set('vehicle-lines', lines.length ? { lines } : undefined)
    })
    return () => {
      off()
      scene.set('vehicle-lines', undefined)
    }
  }, [map, selected, hide])
  // over the markers and under their texts, as the vehicles' numbers are (VehicleLayer.tsx); the mouse goes through it
  return <canvas ref={over} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}
