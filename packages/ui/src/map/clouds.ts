/**
 * The clouds over the map: TP's three layers (Scene/CloudField.cs, Rendering/Shaders.cs), a sheet of each round the camera
 * with the same texture, drift and cover, thinning out towards its edge and into the haze. They are above the vehicle, and
 * there while the camera is under them: from above, as the map is in 2D, there are none. Cloud Density in Map Settings, 0 for none.
 */
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import {
  BufferAttribute, BufferGeometry, Camera, DataTexture, DoubleSide, GLSL3, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, RawShaderMaterial, RedFormat, RepeatWrapping, Scene,
  UnsignedByteType, Vector2, Vector3,
} from 'three'
import {
  CLOUD_FADE, CLOUD_LAYERS, CLOUD_SEED, CLOUD_TEXTURE, cloudBase, cloudCoverages, cloudTexture, DEFAULT_DENSITY, DETAIL_DRIFT, DETAIL_WEIGHT, WEATHER_DRIFT, WEATHER_SCALE, WEATHER_STRENGTH,
} from '@tgcs/core/map3d/clouds.ts'
import { toUtm, zoneFor } from '@tgcs/core/map3d/frame.ts'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { fogRange, viewRadius } from '@tgcs/core/map3d/tiles.ts'
import { cloudFragment } from '../map3d/gl/shaders.ts'
import { fastRef, readSetting } from '../stores/index.ts'
import { useVehicles } from '../stores/vehicles.ts'
import { rgbOf } from '../theme/tokens.ts'
import { cameraEye, haze } from './camera.ts'
import { baseOf } from './poses.ts'
import { rendererOf } from './scene3d.ts'

/** a sheet in meters east and north of the eye's place, at a height above sea level */
const vertex = `precision highp float;
in vec3 position;
uniform mat4 place;
uniform float halfSize;
uniform float z;
uniform float eyeZ;
out vec3 vPosition;
void main() {
  vPosition = vec3(position.xy * halfSize, z - eyeZ);
  gl_Position = place * vec4(position.xy * halfSize, z, 1.0);
}`
const wrap = (v: number): number => v - Math.floor(v)
/** no camera higher than this is under a cloud, in meters above sea level: the highest ground, TP's 1500 m over it, the layers and the vehicle's 1000 m */
const HIGHEST = 30_000
/** how far under a layer the camera is before it is all there, in meters */
const RISE = 900
/** the clouds drift: drawn again this often while they are in sight and nothing else moves the map, in ms */
const DRIFT_MS = 120

class Clouds implements CustomLayerInterface {
  readonly id = 'clouds'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #camera = new Camera()
  #sheets: Mesh<BufferGeometry, RawShaderMaterial>[] | undefined
  #density: Float32Array | undefined
  #cover: { density: number; values: number[] } | undefined
  #base = NaN
  #at = 0
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(map: GlMap) {
    this.#map = map
  }
  onRemove(): void {
    clearTimeout(this.#timer)
    for (const m of this.#sheets ?? []) {
      m.material.uniforms['map']?.value?.dispose?.()
      m.material.dispose()
    }
    this.#sheets?.[0]?.geometry.dispose()
  }
  #make(): Mesh<BufferGeometry, RawShaderMaterial>[] {
    this.#density = cloudTexture(CLOUD_TEXTURE, CLOUD_SEED)
    const map = Object.assign(new DataTexture(Uint8Array.from(this.#density, (v) => Math.round(v * 255)), CLOUD_TEXTURE, CLOUD_TEXTURE, RedFormat, UnsignedByteType), {
      wrapS: RepeatWrapping, wrapT: RepeatWrapping, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4, needsUpdate: true,
    })
    const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3))
    geometry.setIndex([0, 1, 2, 2, 1, 3])
    return CLOUD_LAYERS.map((l) => Object.assign(new Mesh(geometry, new RawShaderMaterial({
      // seen from under it
      glslVersion: GLSL3, vertexShader: vertex, fragmentShader: cloudFragment, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: {
        place: { value: new Matrix4() }, halfSize: { value: 1 }, z: { value: 0 }, eyeZ: { value: 0 }, map: { value: map },
        scale: { value: new Vector2(1 / l.scaleX, 1 / l.scaleY) }, offset: { value: new Vector2() }, detailFactor: { value: 1 / l.detail }, detailOffset: { value: new Vector2() },
        detailWeight: { value: DETAIL_WEIGHT }, weatherFactor: { value: WEATHER_SCALE }, weatherOffset: { value: new Vector2() }, weatherStrength: { value: WEATHER_STRENGTH },
        coverage: { value: 0 }, softness: { value: l.softness }, opacity: { value: l.opacity }, fade: { value: new Vector2() }, fog: { value: new Vector2() }, fogColor: { value: new Vector3() },
      },
    })), { matrixAutoUpdate: false, frustumCulled: false }))
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    const density = readSetting('map3d_cloud_density', DEFAULT_DENSITY)
    if (!(density > 0)) return
    const map = this.#map, eye = cameraEye(map)
    // from far above there are none: the highest is a few kilometers over the ground
    if (eye.alt > HIGHEST) return
    const ground = map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0
    // TP: 1500 m over the ground and 1000 m over the vehicle at least, and there by and by
    const selected = useVehicles.getState().selected, mine = selected === undefined ? undefined : fastRef(selected).current
    const base = cloudBase(ground, mine && selected !== undefined ? baseOf(selected) + mine.alt : ground)
    const now = performance.now(), dt = Math.min(1, (now - this.#at) / 1000)
    this.#at = now
    this.#base = Number.isNaN(this.#base) ? base : this.#base + (base - this.#base) * (1 - Math.exp(-dt / 3))
    // Only those the camera is under: each comes in over the last RISE meters before it, and goes as the camera rises through
    // them, so that the change between the view from above and one from the side is not a jump
    const under = CLOUD_LAYERS.map((l) => Math.min(1, Math.max(0, (this.#base + l.height - eye.alt) / RISE)))
    const over = under.map((u) => u > 0)
    if (!over.some(Boolean)) return
    this.#sheets ??= this.#make()
    if (this.#cover?.density !== density) this.#cover = { density, values: cloudCoverages(this.#density!, CLOUD_TEXTURE, density) }
    // the haze the clouds go into starts and ends further off as there is less of it
    const radius = viewRadius(Math.max(1, eye.alt - ground)), far = 1 / Math.max(0.1, haze()), fog = { start: fogRange(radius).start * far, end: fogRange(radius).end * far }
    const at = MercatorCoordinate.fromLngLat([eye.lng, eye.lat], 0), meter = at.meterInMercatorCoordinateUnits()
    const place = multiply(Array.from(args.defaultProjectionData.mainMatrix), [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, 0, 1])
    // the eye's place in meters, which the texture is laid out by: the clouds stay over the ground as the camera goes
    const { e, n } = toUtm(eye.lat, eye.lng, zoneFor(eye.lat, eye.lng))
    const time = Date.now() / 1000
    // the HUD's horizon, half way to white, as the sky's is
    const color = rgbOf('map.sky3d.horizon').map((v) => (v * 0.5 + 127.5) / 255) as [number, number, number]
    const shown: Mesh[] = []
    this.#sheets.forEach((mesh, i) => {
      if (!over[i]) return
      const l = CLOUD_LAYERS[i]!, u = mesh.material.uniforms, detail = 1 / l.detail
      const drift = (by: number, k: number): [number, number] => [wrap(((e - l.windX * time * by) / l.scaleX) * k), wrap(((n - l.windY * time * by) / l.scaleY) * k)]
      ;(u['place']!.value as Matrix4).fromArray(place)
      u['halfSize']!.value = radius * CLOUD_FADE.end
      u['z']!.value = this.#base + l.height
      u['eyeZ']!.value = eye.alt
      ;(u['offset']!.value as Vector2).set(...drift(1, 1))
      ;(u['detailOffset']!.value as Vector2).set(...drift(DETAIL_DRIFT, detail))
      ;(u['weatherOffset']!.value as Vector2).set(...drift(WEATHER_DRIFT, WEATHER_SCALE))
      u['coverage']!.value = this.#cover!.values[i]!
      u['opacity']!.value = l.opacity * under[i]!
      ;(u['fade']!.value as Vector2).set(radius * CLOUD_FADE.start, radius * CLOUD_FADE.end)
      ;(u['fog']!.value as Vector2).set(fog.start, fog.end)
      ;(u['fogColor']!.value as Vector3).set(...color)
      shown.push(mesh)
    })
    // the highest first: each is seen through the ones under it
    this.#scene.children = shown.reverse()
    rendererOf(map, gl).render(this.#scene, this.#camera)
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => { try { map.triggerRepaint() } catch { /* gone */ } }, DRIFT_MS)
  }
}

const layers = new WeakMap<GlMap, Clouds>()
/** what else is drawn at a height, in MapLibre's own picture: seen before the clouds, so drawn after them */
const OVER = ['vehicle-models', 'scene-3d']
/**
 * The map's clouds. Their layer is kept over everything that lies on the ground and under what else is drawn at a height:
 * MapLibre draws its haze over all that comes before the last layer on the ground, the clouds with it, and what is nearer
 * than the clouds is drawn after them.
 */
export function addClouds(map: GlMap): void {
  if (layers.has(map)) return
  const clouds = new Clouds(map)
  layers.set(map, clouds)
  const place = () => {
    try {
      const order = map.getLayersOrder(), at = order.indexOf(clouds.id)
      if (at < 0) return void map.addLayer(clouds, order.find((id) => OVER.includes(id)))
      // right under the first of those, or last of all
      const first = order.findIndex((id) => OVER.includes(id)), wanted = first < 0 ? order.length - 1 : first - 1
      if (at === wanted || (first >= 0 && at === first - 1)) return
      if (first < 0) map.moveLayer(clouds.id)
      else if (at > first || at < first - 1) map.moveLayer(clouds.id, order[first]!)
    } catch { /* the map is gone, or between two styles */ }
  }
  place()
  // other layers come and go with the screen's parts
  map.on('styledata', place)
}
