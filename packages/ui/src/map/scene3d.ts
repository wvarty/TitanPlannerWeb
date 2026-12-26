/**
 * What the tilted map draws at its height, in MapLibre's own picture so that the ground hides what is behind it: lines as wide
 * on the screen as the 2D map's, and walls. It also knows where a place at a height is on the screen, which the markers and
 * the pictures drawn over the map are put by. By the maintainer everything on the one map is at its height (F-80); TP's 3D map
 * has these in Controls/Map3D/Overlays.
 */
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import { BufferAttribute, BufferGeometry, Camera, DoubleSide, GLSL3, Matrix4, Mesh, RawShaderMaterial, Scene, Vector2, WebGLRenderer } from 'three'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { parseColor } from '@tgcs/core/theme/color.ts'

export interface Point3 { lat: number; lng: number; alt: number }
/** `fade`: it goes out towards its end, as a line that points on. `taper`: it comes to a point there, as an arrowhead. Width in pixels. */
export interface Line3 { path: readonly Point3[]; color: string; width?: number; opacity?: number; fade?: boolean; taper?: boolean }
/** Upright, from `low` to `high` above sea level along its path */
/** `fade`: as TP's 3D map has a fence's exclusions (Overlays/FenceOverlay.cs): `opacity` at the foot, this at `at` of the way up, and nothing at the top */
export interface Wall3 { path: readonly { lat: number; lng: number; low: number; high: number }[]; color: string; opacity?: number; fade?: { at: number; opacity: number } }
export interface Shapes3 { lines?: readonly Line3[]; walls?: readonly Wall3[] }

const lineVertex = `precision highp float;
in vec3 a;
in vec3 b;
in vec2 corner;
in vec4 tint;
in float wide;
in float cap;
uniform mat4 place;
uniform vec2 size;
uniform float near;
out vec4 vTint;
void main() {
  vec4 pa = place * vec4(a, 1.0), pb = place * vec4(b, 1.0);
  vTint = tint;
  // what is behind the eye is cut off at the nearest that is drawn
  if (pa.w < near && pb.w < near) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (pa.w < near) pa = mix(pa, pb, (near - pa.w) / (pb.w - pa.w));
  if (pb.w < near) pb = mix(pb, pa, (near - pb.w) / (pa.w - pb.w));
  vec2 along = (pb.xy / pb.w - pa.xy / pa.w) * size;
  float len = length(along);
  vec2 on = len > 0.0 ? along / len : vec2(0.0);
  vec2 across = len > 0.0 ? vec2(-on.y, on.x) : vec2(1.0, 0.0);
  vec4 p = corner.x < 0.5 ? pa : pb;
  // half its width past each end, where it is capped: two pieces that meet at an angle leave no notch between them
  p.xy += (across * corner.y * wide + on * (corner.x * 2.0 - 1.0) * wide * 0.5 * cap) / size * p.w;
  gl_Position = p;
}`
const wallVertex = `precision highp float;
in vec3 position;
in vec4 tint;
uniform mat4 place;
out vec4 vTint;
void main() {
  vTint = tint;
  gl_Position = place * vec4(position, 1.0);
}`
const fragment = `precision highp float;
in vec4 vTint;
out vec4 color;
void main() {
  color = vTint;
}`

const renderers = new WeakMap<GlMap, WebGLRenderer>()
/** The one renderer of a map's own graphics context. Made while a layer draws: MapLibre takes the card's state as changed after that. */
export function rendererOf(map: GlMap, gl: WebGL2RenderingContext | WebGLRenderingContext): WebGLRenderer {
  let r = renderers.get(map)
  if (!r) renderers.set(map, (r = Object.assign(new WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true }), { autoClear: false })))
  r.resetState()
  r.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
  return r
}

interface Group { anchor: MercatorCoordinate; meshes: Mesh<BufferGeometry, RawShaderMaterial>[] }
const rgb = (color: string): [number, number, number] => (parseColor(color)?.rgb ?? [128, 128, 128]).map((v) => v / 255) as [number, number, number]

export class Scene3D implements CustomLayerInterface {
  readonly id = 'scene-3d'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #groups = new Map<string, Group>()
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #camera = new Camera()
  /** called after each picture: what is put by `project` is put again */
  readonly onDraw = new Set<() => void>()
  /** MapLibre's, from its own coordinates to the screen's, as of the last picture */
  main: number[] | undefined

  constructor(map: GlMap) {
    this.#map = map
  }
  /** The shapes under a name, in place of those it had; none takes them away. */
  set(id: string, shapes: Shapes3 | undefined): void {
    const old = this.#groups.get(id)
    for (const m of old?.meshes ?? []) {
      m.geometry.dispose()
      m.material.dispose()
    }
    this.#groups.delete(id)
    const first = shapes?.lines?.find((l) => l.path.length > 1)?.path[0] ?? shapes?.walls?.find((w) => w.path.length > 1)?.path[0]
    if (shapes && first) {
      const anchor = MercatorCoordinate.fromLngLat([first.lng, first.lat], 0)
      const at = (p: { lat: number; lng: number }, alt: number): [number, number, number] => {
        const c = MercatorCoordinate.fromLngLat([p.lng, p.lat], alt)
        return [c.x - anchor.x, c.y - anchor.y, c.z]
      }
      const meshes = [lines(shapes.lines ?? [], at), walls(shapes.walls ?? [], at)].filter((m) => m !== undefined)
      this.#groups.set(id, { anchor, meshes })
    }
    this.#map.triggerRepaint()
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    this.main = Array.from(args.defaultProjectionData.mainMatrix)
    const shown: Mesh[] = []
    for (const { anchor, meshes } of this.#groups.values()) {
      const place = multiply(this.main, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, anchor.x, anchor.y, 0, 1])
      for (const m of meshes) {
        const u = m.material.uniforms as { place: { value: Matrix4 }; size?: { value: Vector2 }; near?: { value: number } }
        u.place.value.fromArray(place)
        u.size?.value.set(gl.drawingBufferWidth, gl.drawingBufferHeight)
        if (u.near) u.near.value = args.nearZ
        shown.push(m)
      }
    }
    if (shown.length) {
      this.#scene.children = shown
      rendererOf(this.#map, gl).render(this.#scene, this.#camera)
    }
    for (const each of this.onDraw) each()
  }
}

const still = <M extends Mesh>(m: M): M => Object.assign(m, { matrixAutoUpdate: false, frustumCulled: false })
function lines(list: readonly Line3[], at: (p: Point3, alt: number) => [number, number, number]): Mesh<BufferGeometry, RawShaderMaterial> | undefined {
  const count = list.reduce((n, l) => n + Math.max(0, l.path.length - 1), 0)
  if (!count) return undefined
  const a = new Float32Array(count * 12), b = new Float32Array(count * 12), corner = new Float32Array(count * 8), tint = new Float32Array(count * 16), wide = new Float32Array(count * 4), cap = new Float32Array(count * 4)
  const index = new Uint32Array(count * 6)
  let s = 0
  for (const l of list) {
    const color = rgb(l.color), opacity = l.opacity ?? 1, width = (l.width ?? 2) * window.devicePixelRatio, last = l.path.length - 1
    // not one that is seen through, whose pieces would show twice where they overlap
    const capped = opacity >= 1 && !l.fade && !l.taper ? 1 : 0
    const points = l.path.map((p) => at(p, p.alt))
    for (let i = 0; i < last; i++, s++) {
      for (let v = 0; v < 4; v++) {
        a.set(points[i]!, s * 12 + v * 3)
        b.set(points[i + 1]!, s * 12 + v * 3)
        corner.set([v >> 1, v & 1 ? 1 : -1], s * 8 + v * 2)
        const along = (i + (v >> 1)) / last
        tint.set([...color, opacity * (l.fade ? 1 - Math.max(0, along - 0.5) * 2 : 1)], s * 16 + v * 4)
        wide[s * 4 + v] = l.taper ? width * (1 - along) : width
        cap[s * 4 + v] = capped
      }
      index.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 2, s * 4 + 1, s * 4 + 3], s * 6)
    }
  }
  const geometry = new BufferGeometry()
  for (const [name, data, size] of [['a', a, 3], ['b', b, 3], ['corner', corner, 2], ['tint', tint, 4], ['wide', wide, 1], ['cap', cap, 1]] as const) geometry.setAttribute(name, new BufferAttribute(data, size))
  geometry.setIndex(new BufferAttribute(index, 1))
  const material = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: lineVertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2(1, 1) }, near: { value: 1 } },
  })
  return still(new Mesh(geometry, material))
}
function walls(list: readonly Wall3[], at: (p: { lat: number; lng: number }, alt: number) => [number, number, number]): Mesh<BufferGeometry, RawShaderMaterial> | undefined {
  // a side is one piece from its foot to its top, or two where it fades out
  const count = list.reduce((n, w) => n + Math.max(0, w.path.length - 1) * (w.fade ? 2 : 1), 0)
  if (!count) return undefined
  const position = new Float32Array(count * 12), tint = new Float32Array(count * 16), index = new Uint32Array(count * 6)
  let s = 0
  for (const w of list) {
    const color = rgb(w.color), opacity = w.opacity ?? 0.25
    const middle = (p: { low: number; high: number }) => p.low + (p.high - p.low) * (w.fade?.at ?? 1)
    // stronger at its foot, as glass seen from the side
    const bands = w.fade ? [{ from: 0, to: 1, low: opacity, high: w.fade.opacity }, { from: 1, to: 2, low: w.fade.opacity, high: 0 }] : [{ from: 0, to: 2, low: opacity, high: opacity * 0.55 }]
    for (let i = 0; i < w.path.length - 1; i++) {
      const p = w.path[i]!, q = w.path[i + 1]!
      const levels = (r: { low: number; high: number }) => [r.low, middle(r), r.high]
      for (const band of bands) {
        position.set([...at(p, levels(p)[band.from]!), ...at(p, levels(p)[band.to]!), ...at(q, levels(q)[band.from]!), ...at(q, levels(q)[band.to]!)], s * 12)
        for (let v = 0; v < 4; v++) tint.set([...color, v & 1 ? band.high : band.low], s * 16 + v * 4)
        index.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 2, s * 4 + 1, s * 4 + 3], s * 6)
        s++
      }
    }
  }
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(position, 3)).setAttribute('tint', new BufferAttribute(tint, 4))
  geometry.setIndex(new BufferAttribute(index, 1))
  const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: wallVertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { place: { value: new Matrix4() } } })
  return still(new Mesh(geometry, material))
}

const scenes = new WeakMap<GlMap, Scene3D>()
/** The map's own; its layer is put over the others, and again should a new style have taken it away. */
export function sceneOf(map: GlMap): Scene3D {
  let s = scenes.get(map)
  if (!s) scenes.set(map, (s = new Scene3D(map)))
  try { if (!map.getLayer(s.id)) map.addLayer(s) } catch { /* the map is gone, or between two styles */ }
  return s
}
/** Where a place at a height is on the map's screen, in its own pixels; undefined behind the eye and before the first picture. */
export function project3(map: GlMap, p: Point3): { x: number; y: number } | undefined {
  const m = scenes.get(map)?.main
  if (!m) return undefined
  const c = MercatorCoordinate.fromLngLat([p.lng, p.lat], p.alt)
  const w = m[3]! * c.x + m[7]! * c.y + m[11]! * c.z + m[15]!
  if (w <= 0) return undefined
  const { clientWidth, clientHeight } = map.getContainer()
  return { x: (((m[0]! * c.x + m[4]! * c.y + m[8]! * c.z + m[12]!) / w + 1) / 2) * clientWidth, y: ((1 - (m[1]! * c.x + m[5]! * c.y + m[9]! * c.z + m[13]!) / w) / 2) * clientHeight }
}
