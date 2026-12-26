/**
 * The vehicles and the aircraft around as models at their height, from whatever side the map is looked at. TP
 * Map3D.Vehicles.cs, VehicleOverlay.DrawModel and Overlays/AdsbOverlay.cs: a model for each type or the person's own STL file,
 * the selected vehicle in the chosen color, the others half transparent. Drawn by MapLibre in its own picture, so the ground
 * hides what is behind it. From afar a model is as large as the 2D map's picture of it was, so that it can be found.
 */
import { useEffect, useRef } from 'react'
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import { Camera, GLSL3, Matrix3, Matrix4, Mesh, RawShaderMaterial, Scene, Vector4, type BufferGeometry } from 'three'
import { multiply, type Mat4 } from '@tpn/core/map3d/matrix.ts'
import type { ModelName } from '@tpn/core/map3d/model.ts'
import { predict } from '@tpn/core/outputs/adsb/index.ts'
import { parseColor, readColor } from '@tpn/core/theme/color.ts'
import { toast } from '../components/index.ts'
import { MapSources, modelUrl } from '../map3d/sources.ts'
import { defaults, useMap3D } from '../map3d/settings.ts'
import { useSceneVehicles } from '../map3d/vehicles.ts'
import { desktop, fastRef, readField, readParam, readSetting, useSelectedKey } from '../stores/index.ts'
import { token } from '../theme/tokens.ts'
import { planeColor, sprite, useTraffic } from './airspace/traffic.ts'
import { useMap } from './MapView.tsx'
import { posesOf, type Pose } from './poses.ts'
import { project3, rendererOf, sceneOf, type Line3 } from './scene3d.ts'
import { lineColors, useFlatVehicles } from './VehicleLayer.tsx'

const RAD = Math.PI / 180
/** the least a vehicle's model and an aircraft's are on the screen, in pixels, and an aircraft's real span in meters */
const LEAST = 44, LEAST_TRAFFIC = 34, SPAN = 40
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

/** `flat`: the vehicles are pictures over the map (VehicleLayer.tsx), and only the aircraft around are models */
export interface ModelOptions { scale: number; color: string; stlPath: string; selected: string | undefined; hide: string | undefined; flat: boolean }
interface Drawn { lat: number; lng: number; alt: number; turn: Mat4; geometry: BufferGeometry; color: readonly number[]; opacity: number; /** to a meter of the model's own, and the least it is on the screen */ k: number; least: number }

class Models implements CustomLayerInterface {
  readonly id = 'vehicle-models'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #camera = new Camera()
  readonly #pool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #geometries = new Map<string, BufferGeometry | 'loading'>()
  #gone = false
  options: ModelOptions = { scale: defaults.scale, color: defaults.color, stlPath: '', selected: undefined, hide: undefined, flat: false }

  constructor(map: GlMap) {
    this.#map = map
  }
  onRemove(): void {
    this.#gone = true
    for (const g of new Set(this.#geometries.values())) if (g !== 'loading') g.dispose()
    for (const m of this.#pool) m.material.dispose()
  }
  /** `own`: the person's STL file stands for the vehicles' models, not for the aircraft around */
  #geometry(name: ModelName, own = true): BufferGeometry | undefined {
    const stlPath = own ? this.options.stlPath : ''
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
      const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, base: { value: new Vector4() } } })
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
      // not the one that is looked from, whose model would be all around the eye
      if (p.key === hide || (!own && others === 'Hidden')) continue
      const geometry = this.#geometry(p.name)
      if (!geometry) continue
      const box = geometry.boundingBox!
      poses.spans.set(p.key, (Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) * scale) / 1000)
      out.push({ lat: p.lat, lng: p.lng, alt: p.alt, turn: turned(p.model), geometry, color, opacity: own || others === 'Normal' ? 1 : 0.5, k: scale / 1000, least: LEAST })
    }
    const { planes } = useTraffic.getState()
    const now = Date.now()
    for (const p of planes) {
      if (p.obstacle !== undefined) continue
      const { name, scale: size } = sprite(p.category)
      const geometry = this.#geometry(name === 'rotocraft' ? 'helicopter' : name === 'uav' ? 'copter' : 'plane', false)
      if (!geometry) continue
      const at = predict(p, now), ground = this.#map.queryTerrainElevation([at.lng, at.lat])
      const box = geometry.boundingBox!, span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)
      out.push({
        lat: at.lat, lng: at.lng, alt: Math.max(at.alt, (ground ?? at.alt) + 2), turn: turned({ roll: 0, pitch: 0, yaw: p.trackKnown ? p.heading : 0, noseUp: 0 }), geometry,
        color: (parseColor(planeColor(p))?.rgb ?? [255, 255, 255]).map((v) => v / 255), opacity: 1, k: (SPAN * size * 2) / span, least: LEAST_TRAFFIC,
      })
    }
    return out
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    const main = Array.from(args.defaultProjectionData.mainMatrix)
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
    const shown: Mesh[] = []
    for (const d of this.#list()) {
      const at = MercatorCoordinate.fromLngLat([d.lng, d.lat], d.alt)
      const meter = at.meterInMercatorCoordinateUnits()
      // east, north and up in meters to the map's own, which has south for more
      const world = multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1])
      const each = pixels(world, 1, width, height) / window.devicePixelRatio
      if (!(each > 0)) continue
      const box = d.geometry.boundingBox!, span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)
      const k = Math.max(d.k, d.least / (each * span))
      const mesh = this.#mesh(shown.length)
      const { place, turn, base } = mesh.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; base: { value: Vector4 } }
      place.value.fromArray(multiply(world, multiply(d.turn, [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1])))
      turn.value.set(d.turn[0]!, d.turn[4]!, d.turn[8]!, d.turn[1]!, d.turn[5]!, d.turn[9]!, d.turn[2]!, d.turn[6]!, d.turn[10]!)
      base.value.set(d.color[0]!, d.color[1]!, d.color[2]!, d.opacity)
      mesh.material.transparent = d.opacity < 1
      mesh.geometry = d.geometry
      shown.push(mesh)
    }
    this.#scene.children = shown
    if (shown.length) rendererOf(this.#map, gl).render(this.#scene, this.#camera)
  }
}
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
  const here = project3(map, p), east = project3(map, { ...away(p, 90, 20), alt: p.alt }), north = project3(map, { ...away(p, 0, 20), alt: p.alt })
  if (!f || !here || !east || !north) return []
  const each = Math.max(Math.hypot(east.x - here.x, east.y - here.y), Math.hypot(north.x - here.x, north.y - here.y)) / 20
  const reach = Math.min(50_000, Math.max(5, readSetting('GMapMarkerBase_length', 500) / Math.max(each, 1e-6)))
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
  const here = project3(map, p), east = project3(map, { ...away(p, 90, 20), alt: p.alt })
  if (!here || !east) return []
  const each = Math.hypot(east.x - here.x, east.y - here.y) / 20
  return ([['AVD_W_DIST_XY', 'map.vehicle.avoidWarn'], ['AVD_F_DIST_XY', 'map.vehicle.avoidFail']] as const).flatMap(([name, color]) => {
    const m = readParam(name, p.key)?.value ?? 0
    return m > 0 && m * each >= 20 ? [{ path: Array.from({ length: 49 }, (_, i) => ({ ...away(p, i * 7.5, m), alt: p.alt })), color: token(color), width: 1.5 }] : []
  })
}

/** `hide`: the vehicle that is looked from, whose model would be all around the eye. */
export function ModelLayer({ hide }: { hide?: string | undefined }) {
  const map = useMap()
  const scenes = useSceneVehicles()
  const { scale, color, stlPath } = useMap3D()
  const selected = useSelectedKey()
  const flat = useFlatVehicles()
  const layer = useRef<Models>(undefined)
  useEffect(() => {
    const l = new Models(map)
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
  return null
}
