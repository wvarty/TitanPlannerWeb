/**
 * Where each vehicle is for what the map draws in 3D, eased as TP's 3D map eases it (Scene/VehicleTracker.cs). One for a map:
 * the models and the camera that goes with a vehicle read the same place, worked out once a frame, so that neither trembles
 * against the other.
 */
import type { Map as GlMap } from 'maplibre-gl'
import type { SceneVehicle } from '@tgcs/core/api/map3d.ts'
import { WorldFrame } from '@tgcs/core/map3d/frame.ts'
import { modelFor, type ModelName } from '@tgcs/core/map3d/model.ts'
import { VehicleTracker } from '@tgcs/core/map3d/tracker.ts'
import type { LatLngAlt } from '@tgcs/core/state/geo.ts'
import { fastRef, readField, readParam, readSetting } from '../stores/index.ts'
import { groundOf } from './heights.ts'
import { useLinks, useVehicles } from '../stores/vehicles.ts'

export interface Pose {
  key: string
  lat: number
  lng: number
  /** meters above sea level, never under the ground that is drawn */
  alt: number
  roll: number
  pitch: number
  yaw: number
  /** the model's own turns: other than the above for a tailsitter only */
  model: { roll: number; pitch: number; yaw: number; noseUp: number }
  name: ModelName
}
interface View { tracker: VehicleTracker; place: string; at: number; pose: Pose | undefined }

/**
 * What a vehicle's heights above home count from, above sea level: the ground at home, as TP's 3D map has it
 * (Map3D.Vehicles.cs), or what the vehicle itself says until that is known.
 */
export function baseOf(key: string): number {
  const f = fastRef(key).current
  const home = readField<LatLngAlt>('HomeLocation', key)
  const reference = home && (home.lat !== 0 || home.lng !== 0) ? groundOf(home) : undefined
  return reference === undefined ? (f ? f.altasl - f.alt : 0) : reference + (readField('altoffsethome', key) ?? 0)
}

export class Poses {
  readonly #map: GlMap
  readonly #frame = new WorldFrame()
  readonly #views = new Map<string, View>()
  readonly #heard = new Set<(now: number) => void>()
  #users = 0
  #drawn = ''
  #raf = 0
  scenes: readonly SceneVehicle[] = []
  /** how long each vehicle's model is at its longest, in meters, once it is drawn: the chase camera's distance is by it */
  readonly spans = new Map<string, number>()

  constructor(map: GlMap) {
    this.#map = map
  }
  get(key: string | undefined): Pose | undefined {
    return key === undefined ? undefined : this.#views.get(key)?.pose
  }
  all(): Pose[] {
    return [...this.#views.values()].flatMap((v) => (v.pose ? [v.pose] : []))
  }
  /** Runs while someone uses it. `each`: called every frame once the places are worked out. */
  use(each?: (now: number) => void): () => void {
    if (each) this.#heard.add(each)
    if (this.#users++ === 0) this.#raf = requestAnimationFrame(this.#tick)
    return () => {
      if (each) this.#heard.delete(each)
      if (--this.#users === 0) cancelAnimationFrame(this.#raf)
    }
  }
  #tick = (): void => {
    this.#raf = requestAnimationFrame(this.#tick)
    const now = performance.now()
    this.#update(now)
    for (const each of this.#heard) each(now)
    // the models are in the map's own picture, which is drawn again as one of them has moved
    const now3 = this.all().map((p) => `${p.lat.toFixed(7)} ${p.lng.toFixed(7)} ${p.alt.toFixed(1)} ${p.yaw.toFixed(1)} ${p.roll.toFixed(1)} ${p.pitch.toFixed(1)}`).join()
    if (now3 !== this.#drawn) {
      this.#drawn = now3
      this.#map.triggerRepaint()
    }
  }
  #known(key: string): boolean {
    const f = fastRef(key).current
    if (!f || (f.lat === 0 && f.lng === 0)) return false
    return this.scenes.find((s) => s.key === key)?.known ?? true
  }
  #position(key: string): LatLngAlt {
    const f = fastRef(key).current!
    return { lat: f.lat, lng: f.lng, alt: baseOf(key) + f.alt }
  }
  #update(now: number): void {
    const { vehicles, selected } = useVehicles.getState()
    const { links } = useLinks.getState()
    for (const key of this.#views.keys()) if (!vehicles[key] || !this.#known(key)) this.#views.delete(key)
    for (const v of Object.values(vehicles)) {
      if (v.canNode || this.#views.has(v.key) || !['open', 'playback'].includes(links[v.linkId]?.state ?? '') || !this.#known(v.key)) continue
      this.#views.set(v.key, { tracker: new VehicleTracker(), place: '', at: 0, pose: undefined })
    }
    const first = fastRef(selected ?? [...this.#views.keys()][0] ?? '').current
    if (first) this.#frame.update(first.lat, first.lng)
    const smooth = readSetting('map3d_smooth_movement', true)
    for (const [key, view] of this.#views) {
      const f = fastRef(key).current!
      const place = `${f.lat} ${f.lng} ${f.alt}`
      // the vehicle's clock and a log's are others than this one, so a fix is as old as the last change seen here
      if (view.place !== place) Object.assign(view, { place, at: now })
      const ground = this.#map.queryTerrainElevation([f.lng, f.lat]) ?? 0
      const scene = this.scenes.find((s) => s.key === key)
      const t = view.tracker
      t.update(this.#frame, {
        position: this.#position(key), time: view.at, velocity: { x: readField('vx', key) ?? 0, y: readField('vy', key) ?? 0, z: readField('vz', key) ?? 0 },
        roll: f.roll, pitch: f.pitch, yaw: f.yaw, navBearing: f.nav_bearing, gpsHeading: f.groundcourse, armed: readField<boolean>('armed', key) === true,
      }, ground, smooth, now, scene?.tailsitter)
      const at = this.#frame.toLatLng(t.x, t.y)
      view.pose = {
        key, lat: at.lat, lng: at.lng, alt: t.z, roll: t.roll, pitch: t.pitch, yaw: t.yaw, model: { ...t.model },
        name: scene?.model ?? modelFor(vehicles[key]!.type, readParam('Q_ENABLE', key)?.value === 1),
      }
    }
  }
}

const made = new WeakMap<GlMap, Poses>()
export function posesOf(map: GlMap): Poses {
  let p = made.get(map)
  if (!p) made.set(map, (p = new Poses(map)))
  return p
}
