/**
 * The 3D map without its controls: each frame it takes what the planner knows, moves the vehicles and the camera, has the
 * terrain loaded and everything drawn. TP Map3D.cs, Map3D.Vehicles.cs, Map3D.Input.cs and the Overlays. Outside React, as it runs at the screen's rate.
 */
import type { BufferGeometry } from 'three'
import type { SceneVehicle } from '@tgcs/core/api/map3d.ts'
import { chase, dragged, firstPerson, forwardOf, leastChase, looked, lookFrom, MapFollower, nearPlane, zoomed, type Camera } from '@tgcs/core/map3d/camera.ts'
import { cloudBase } from '@tgcs/core/map3d/clouds.ts'
import { exclusions, lowestAlong, wallHeight, wallVertices, type Wall } from '@tgcs/core/map3d/fence.ts'
import { WorldFrame } from '@tgcs/core/map3d/frame.ts'
import { GroundPatches } from '@tgcs/core/map3d/ground.ts'
import { Frustum, lookAt, multiply, perspective, toScreen, type Mat4, type Vec3 } from '@tgcs/core/map3d/matrix.ts'
import { beaconPulse, drawHeight, homeReference, markerOpacity, navigationTarget, planLine, scenePoints, targetPoints, type ScenePoint } from '@tgcs/core/map3d/mission.ts'
import { isPlaneType, modelFor, type ModelName } from '@tgcs/core/map3d/model.ts'
import { FrameStats } from '@tgcs/core/map3d/stats.ts'
import { Terrain } from '@tgcs/core/map3d/terrain.ts'
import { fogRange, maxZoomFor, viewRadius } from '@tgcs/core/map3d/tiles.ts'
import { VehicleTracker } from '@tgcs/core/map3d/tracker.ts'
import { facingCircle, LEAST_HIT, sceneTraffic, type SceneAircraft } from '@tgcs/core/map3d/traffic.ts'
import { directionLine, Trail, turnArc } from '@tgcs/core/map3d/trail.ts'
import { distanceOf, type LatLng, type LatLngAlt } from '@tgcs/core/mission/geodesy.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { markerColor, markerStyle } from '@tgcs/core/mission/overlay.ts'
import { parseColor } from '@tgcs/core/theme/color.ts'
import type { Poi } from '@tgcs/core/poi/poi.ts'
import { useTraffic } from '../map/airspace/traffic.ts'
import { missionStyle } from '../map/mission-style.ts'
import { desktop, fastRef, readField, readParam, readSetting, writeSetting, type KnownItem } from '../stores/index.ts'
import { onSettings } from '../stores/settings.ts'
import { useLinks, useVehicles } from '../stores/vehicles.ts'
import { areas, MARKER } from './gl/atlas.ts'
import { Gl, OVERLAY_NEAR, type ModelDraw } from './gl/scene.ts'
import { keys, readMap3D, cameraMode, type CameraMode } from './settings.ts'
import { MapSources, modelUrl } from './sources.ts'
import { amount, rgbOf, token, useTokens, type TokenName } from '../theme/tokens.ts'
import { readColor } from '@tgcs/core/theme/color.ts'

const RAD = Math.PI / 180
/** Without anything moving it is drawn this often, for what has come meanwhile */
const IDLE_MS = 1000
const LOOK_MS = 100
/** After the mouse or a change of what it shows */
const ACTIVE_MS = 2000
/** Between two points of the trail, whatever the screen's rate */
const TRAIL_MS = 1000 / 60
/** Disconnected, the eye is this high above the ground at the 2D map's middle. */
const FREE_HEIGHT = 100
/** TP GMapMarkerBase.InactiveOpacity */
const FADED = 0.5
/** A POI's and a rally point's half size against the waypoints'. TP PointsOverlay.cs */
const POI_SIZE = 0.45, RALLY_SIZE = 0.55
/**
 * A waypoint as the 2D map has it (map/MapView.css .wpm), beside the rally point's 24 pixels there: 22 across, 26 for the one that
 * is flown to, a border of 1.5 and a number of 11 in a line of that height.
 */
const WAYPOINT_SIZE = (RALLY_SIZE * MARKER) / 24, ACTIVE = 26 / MARKER, INNER = (MARKER - 3) / MARKER
/** half the height of a character's cell, in a marker's half side: 11 pixels of text, which is three quarters of its cell */
const TEXT = ((11 / MARKER) * 2) / 0.75 / 2
const PULSE_MS = 3000
const PULSES = 2
const RING_NEAREST = 30.5
type Color = readonly [number, number, number]
const unit = (c: Color): Color => [c[0] / 255, c[1] / 255, c[2] / 255]
/** a token's color, 0 to 1 */
const ink = (name: TokenName): Color => unit(rgbOf(name))
/** any color a mission's style or a theme has, as a tint */
const shade = (color: string): Color => unit(parseColor(color)?.rgb ?? [128, 128, 128])

interface View { tracker: VehicleTracker; trail: Trail; ground: number; place: string; at: number; trailAt: number; scene: SceneVehicle }
export interface SceneStats {
  connected: boolean; mode: 'Chase' | 'FPV' | 'Free look'; heading: number; pitch: number; fov: number; radius: number; fogStart: number; fogEnd: number; maxZoom: number; zone: number; originMoves: number
  terrainMs: number; gpu: string; gl: string; elevationError: string
}
/** A POI or a rally point where it was drawn: its altitude in meters, for a rally point, and its name or number. */
export interface PointHit { name: string; alt?: number }
export interface Hit { aircraft: SceneAircraft; ownAlt: number }
const at0 = (p: LatLng | undefined): boolean => !p || (p.lat === 0 && p.lng === 0)

export class Engine {
  readonly canvas = document.createElement('canvas')
  readonly frame = new WorldFrame()
  readonly stats = new FrameStats(160)
  readonly scene: SceneStats = { connected: false, mode: 'Free look', heading: 0, pitch: 0, fov: 60, radius: 0, fogStart: 0, fogEnd: 0, maxZoom: 0, zone: 0, originMoves: 0, terrainMs: 0, gpu: '', gl: '', elevationError: '' }
  readonly terrain: Terrain<ImageBitmap>
  readonly #gl: Gl
  readonly #sources = new MapSources()
  readonly #ground: GroundPatches
  readonly #views = new Map<string, View>()
  readonly #follower = new MapFollower()
  readonly #models = new Map<string, BufferGeometry | 'loading'>()
  readonly #off: (() => void)[] = []
  #settings = readMap3D()
  #scenes: readonly SceneVehicle[] = []
  #items: readonly KnownItem[] = []
  #pois: readonly Poi[] = []
  #rally: readonly MissionItem[] = []
  #fence: { corners: LatLng[][]; walls: Wall[]; complete: boolean; ground: number; frame: number; height: number } = { corners: [], walls: [], complete: true, ground: -1, frame: -1, height: NaN }
  /** the nearest the chase camera comes to the model it follows */
  #least = 0
  #running = false
  #lost = false
  #disposed = false
  #raf = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #lastFrame = 0
  #activeUntil = 0
  #groundHeight = 0
  #maxZoom = 20
  #size = { width: 0, height: 0, ratio: 1 }
  #free = { yaw: 0, pitch: -10 }
  #lastYaw = 0
  #place: { distance: number; height: number; angle: number }
  #clouds = { base: NaN, at: 0 }
  #plan: { key: string; path: LatLngAlt[]; complete: boolean; version: number } = { key: '', path: [], complete: true, version: -1 }
  #marked: { hit: PointHit; x: number; y: number; radius: number }[] = []
  #aircraft: { air: SceneAircraft; x: number; y: number; radius: number }[] = []
  #ownAlt = 0
  #markers = false
  #connected = false
  #ring = ''
  /** a custom model that can't be read is said once */
  onProblem: (text: string) => void = () => {}

  constructor() {
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none'
    this.#ring = this.#settings.color
    this.#gl = new Gl(this.canvas, this.#ring)
    const tone = () => this.#gl.tone(amount('map.imagery.saturation'), amount('map.imagery.contrast'), amount('map.imagery.brightness'))
    tone()
    this.#off.push(useTokens.subscribe(() => {
      tone()
      this.#gl.atlas.paint()
      this.wake()
    }))
    this.#ground = new GroundPatches((id, n) => this.#sources.heights(id, n))
    this.terrain = new Terrain<ImageBitmap>(this.frame, { load: this.#sources.load, gpu: this.#gl, drop: (r) => r.image?.close() })
    this.#place = this.#placement()
    const gl = this.#gl.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    this.scene.gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    this.scene.gl = String(gl.getParameter(gl.VERSION))
    this.canvas.addEventListener('webglcontextlost', () => {
      this.#lost = true
      this.terrain.pause()
      this.terrain.releaseAll()
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.#lost = false
      this.wake()
    })
    this.#off.push(onSettings(() => {
      const next = readMap3D()
      const was = this.#settings
      if (JSON.stringify(next) === JSON.stringify(was)) return
      this.#settings = next
      if (next.cameraDist !== was.cameraDist || next.cameraHeight !== was.cameraHeight || next.cameraAngle !== was.cameraAngle) this.#place = this.#placement()
      this.wake()
    }))
  }
  #placement = () => ({ distance: this.#settings.cameraDist, height: this.#settings.cameraHeight, angle: this.#settings.cameraAngle })

  // -- what the view tells it

  get connected(): boolean {
    return this.#connected
  }
  set layers(ids: string[]) {
    if (ids.join() === this.#sources.layers.join()) return
    const first = this.#sources.layers.length === 0
    this.#sources.layers = ids
    if (!first) this.terrain.releaseAll()
    this.wake()
  }
  maxTileZoom = 24
  set scenes(list: readonly SceneVehicle[]) {
    this.#scenes = list
    this.wake()
  }
  set items(list: readonly KnownItem[]) {
    this.#items = list
    this.#plan.key = ''
    this.wake()
  }
  set pois(list: readonly Poi[]) {
    this.#pois = list
    this.wake()
  }
  set rally(list: readonly MissionItem[]) {
    this.#rally = list
    this.wake()
  }
  set fence(list: readonly MissionItem[]) {
    this.#fence = { ...this.#fence, corners: exclusions(list), frame: -1 }
    this.wake()
  }
  resize(width: number, height: number): void {
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    if (width < 1 || height < 1) return
    this.#size = { width, height, ratio }
    this.#gl.resize(width, height, ratio)
    // an emptied canvas would blink until the next frame
    if (this.#running && !this.#lost) this.#draw(performance.now())
    this.wake()
  }
  drag(dx: number, dy: number): void {
    if (this.#connected) this.#place = dragged(this.#place, dx, dy)
    else this.#free = looked(this.#free, dx, dy)
    this.wake()
  }
  wheel(notches: number): void {
    if (this.#connected) this.#place = zoomed(this.#place, notches, this.#least)
    this.wake()
  }
  behind(): void {
    this.#place.angle = 0
    this.wake()
  }
  /** Dragging isn't written each time: TP does when the map is hidden or the planner closes. */
  saveCamera(): void {
    for (const [name, value, was] of [['cameraDist', this.#place.distance, this.#settings.cameraDist], ['cameraHeight', this.#place.height, this.#settings.cameraHeight], ['cameraAngle', this.#place.angle, this.#settings.cameraAngle]] as const)
      if (value !== was) writeSetting(keys[name], Math.round(value * 1000) / 1000)
  }
  /** The aircraft at a place on the canvas, the nearest to our vehicle. */
  aircraftAt(x: number, y: number): Hit | undefined {
    const hit = this.#aircraft.findLast((a) => Math.hypot(x - a.x, y - a.y) <= a.radius)
    return hit && { aircraft: hit.air, ownAlt: this.#ownAlt }
  }

  /** The POI or rally point at a place on the canvas, the nearest. */
  pointAt(x: number, y: number): PointHit | undefined {
    return this.#marked.findLast((a) => Math.hypot(x - a.x, y - a.y) <= a.radius)?.hit
  }

  // -- the loop

  start(): void {
    if (this.#running || this.#disposed) return
    this.#running = true
    // from where they are now, not eased in from where they were
    for (const v of this.#views.values()) v.tracker.reset()
    this.#lastFrame = 0
    this.wake()
  }
  stop(): void {
    this.#running = false
    cancelAnimationFrame(this.#raf)
    clearTimeout(this.#timer)
    this.#raf = 0
    this.#timer = undefined
    this.terrain.pause()
    this.saveCamera()
  }
  /** Something has changed: drawn at full rate for a moment. */
  wake(): void {
    this.#activeUntil = performance.now() + ACTIVE_MS
    if (!this.#running || this.#raf) return
    clearTimeout(this.#timer)
    this.#raf = requestAnimationFrame(this.#tick)
  }
  #tick = (): void => {
    this.#raf = 0
    if (!this.#running) return
    const now = performance.now()
    if (this.#needsFrame(now)) {
      this.#raf = requestAnimationFrame(this.#tick)
      this.#draw(now)
      return
    }
    if (now - this.#lastFrame >= IDLE_MS) this.#draw(now)
    this.#timer = setTimeout(this.#tick, LOOK_MS)
  }
  #needsFrame(now: number): boolean {
    if (this.#lost) return false
    return now < this.#activeUntil || this.#hasVehicle() || this.terrain.busy || this.#settings.nerds || this.#markers || this.#aircraft.length > 0 || this.#mapMoved()
  }
  #hasVehicle(): boolean {
    const { links } = useLinks.getState()
    return Object.values(useVehicles.getState().vehicles).some((v) => ['open', 'playback'].includes(links[v.linkId]?.state ?? '') && this.#known(v.key))
  }
  #mapMoved(): boolean {
    const m = this.#map2D()
    return m !== undefined && this.#follower.at !== undefined && distanceOf(m, this.#follower.at) > 30
  }
  #map2D(): LatLng | undefined {
    const p = { lat: readSetting('maplast_lat', 0), lng: readSetting('maplast_lng', 0) }
    return at0(p) ? undefined : p
  }
  #known(key: string): boolean {
    const f = fastRef(key).current
    if (!f || at0(f)) return false
    return this.#scenes.find((s) => s.key === key)?.known ?? this.#scenes.length === 0
  }

  /** Every vehicle with a position has a view; those that have gone lose theirs. */
  #sync(): void {
    const { vehicles } = useVehicles.getState()
    const { links } = useLinks.getState()
    for (const key of this.#views.keys()) if (!vehicles[key] || !this.#known(key)) this.#views.delete(key)
    for (const v of Object.values(vehicles)) {
      if (v.canNode || this.#views.has(v.key) || !['open', 'playback'].includes(links[v.linkId]?.state ?? '') || !this.#known(v.key)) continue
      this.#views.set(v.key, { tracker: new VehicleTracker(), trail: new Trail(), ground: 0, place: '', at: 0, trailAt: 0, scene: { key: v.key, known: true, model: 'plane' } })
    }
    for (const [key, view] of this.#views)
      view.scene = this.#scenes.find((s) => s.key === key) ?? { key, known: true, model: modelFor(vehicles[key]!.type, readParam('Q_ENABLE', key)?.value === 1) }
  }

  /** As every height above home is: from the ground at home. */
  #position(key: string): LatLngAlt {
    const f = fastRef(key).current!
    const home = readField<LatLngAlt>('HomeLocation', key)
    const reference = homeReference(home, this.#ground.at) ?? this.#ground.at(f.lat, f.lng)
    return { lat: f.lat, lng: f.lng, alt: reference === undefined ? f.altasl : reference + f.alt + (readField('altoffsethome', key) ?? 0) }
  }
  #velocity = (key: string): Vec3 => ({ x: readField('vx', key) ?? 0, y: readField('vy', key) ?? 0, z: readField('vz', key) ?? 0 })

  #move(now: number, smooth: boolean): void {
    for (const [key, view] of this.#views) {
      const f = fastRef(key).current!
      const place = `${f.lat} ${f.lng} ${f.alt}`
      // the vehicle's clock and a log's are others than this one, so a fix is as old as the last change seen here
      if (view.place !== place) Object.assign(view, { place, at: now })
      view.ground = this.#ground.at(f.lat, f.lng) ?? view.ground
      const armed = readField<boolean>('armed', key) === true
      view.tracker.update(this.frame, {
        position: this.#position(key), time: view.at, velocity: this.#velocity(key), roll: f.roll, pitch: f.pitch, yaw: f.yaw, navBearing: f.nav_bearing, gpsHeading: f.groundcourse, armed,
      }, view.ground, smooth, now, view.scene.tailsitter)
      if (now < view.trailAt) continue
      view.trailAt = Math.max(view.trailAt, now - TRAIL_MS) + TRAIL_MS
      view.trail.record(this.frame, view.tracker, this.#settings.trail, armed, readSetting('NUM_tracklength', 200) * 15)
    }
  }

  #camera(own: View | undefined, center: LatLng): Camera {
    const s = this.#settings
    if (!own) {
      const p = this.frame.toLocal(center.lat, center.lng)
      return lookFrom({ ...p, z: this.#groundHeight + FREE_HEIGHT }, this.#lastYaw + this.#free.yaw, this.#free.pitch)
    }
    const t = own.tracker
    this.#lastYaw = t.yaw
    if (s.fpv) return firstPerson(t, this.#groundHeight + 1)
    // never in the model
    this.#least = this.#clearance(own.scene.model)
    return chase(t, Math.max(this.#place.distance, this.#least), this.#place.height, this.#place.angle)
  }

  #clearance(name: ModelName): number {
    const model = this.#model(name)
    if (!model) return 0
    if (!model.boundingBox) model.computeBoundingBox()
    const { min, max } = model.boundingBox!, k = this.#settings.scale / 1000
    return leastChase([min.x * k, min.y * k, min.z * k], [max.x * k, max.y * k, max.z * k])
  }

  #draw(now: number): void {
    if (this.#lost || this.#size.width === 0) return
    const started = performance.now()
    const s = this.#settings
    const selected = useVehicles.getState().selected
    const { links } = useLinks.getState()
    const vehicle = selected === undefined ? undefined : useVehicles.getState().vehicles[selected]
    const smooth = s.smooth && links[vehicle?.linkId ?? '']?.state !== 'playback'
    this.#sync()
    const own = selected === undefined ? undefined : this.#views.get(selected)
    this.#connected = own !== undefined
    const followed = this.#follower.update(this.#map2D(), now, distanceOf)
    const center = own ? fastRef(selected!).current! : followed
    if (!center) return
    if (own) this.#follower.at = { lat: center.lat, lng: center.lng }

    this.frame.update(center.lat, center.lng)
    this.#groundHeight = this.#ground.at(center.lat, center.lng) ?? this.terrain.heightAt(center.lat, center.lng) ?? this.#groundHeight
    this.#move(now, smooth)
    const camera = this.#camera(own, center)
    const { eye } = camera
    const { width, height, ratio } = this.#size
    const forward = forwardOf(camera)
    const above = Math.max(1, eye.z - this.#groundHeight)
    const radius = viewRadius(above)
    const fov = s.fov * RAD
    const near = nearPlane(above)
    const far = radius * 1.05
    const view = this.#viewMatrix(camera, forward)
    const terrainProjection = perspective(fov, width / height, near, far)
    const overlayProjection = perspective(fov, width / height, OVERLAY_NEAR, far)

    const before = performance.now()
    const at = this.frame.toLatLng(eye.x, eye.y)
    this.#maxZoom = maxZoomFor(eye.z - this.#groundHeight, this.#maxZoom)
    if (this.#sources.layers.length) this.terrain.update({
      camera: eye, forward, lat: at.lat, lng: at.lng, viewRadius: radius, viewportHeight: height * ratio, fovY: fov, maxZoom: Math.min(this.#maxZoom, this.maxTileZoom), referenceHeight: this.#groundHeight,
      // boxes are tested where they are, the camera not being at 0, 0, 0
      frustum: new Frustum(multiply(terrainProjection, multiply(view, moved(eye)))),
    })
    Object.assign(this.scene, { terrainMs: performance.now() - before, elevationError: this.#sources.elevationError })

    this.#drawTraffic(own, center, eye, multiply(terrainProjection, view), fov, smooth)
    this.#drawFence(own)
    this.#drawMission(own, selected, eye, now, multiply(overlayProjection, view), fov, view)
    if (own) this.#drawOwn(own, selected!, eye, smooth)
    this.#gl.lines.end()
    const models = this.#drawVehicles(own, eye, now)

    const base = cloudBase(this.#groundHeight, own ? own.tracker.z : eye.z)
    const dt = Math.min(1, (now - this.#clouds.at) / 1000)
    this.#clouds = { at: now, base: Number.isNaN(this.#clouds.base) ? base : this.#clouds.base + (base - this.#clouds.base) * (1 - Math.exp(-dt / 3)) }
    const m = view
    this.#gl.render({
      eye, view, terrainProjection, overlayProjection, near, tan: [Math.tan(fov / 2) * (width / height), Math.tan(fov / 2)], right: { x: m[0]!, y: m[4]!, z: m[8]! }, up: { x: m[1]!, y: m[5]!, z: m[9]! }, forward,
      radius, ground: this.#groundHeight, sky: sky(), originE: this.frame.originE, originN: this.frame.originN, clouds: s.clouds > 0 ? { density: s.clouds, base: this.#clouds.base, time: now / 1000 } : undefined, tree: this.terrain.tree, models,
    })

    const { start, end } = fogRange(radius)
    const mode: Record<CameraMode, SceneStats['mode']> = { chase: 'Chase', fpv: 'FPV' }
    Object.assign(this.scene, {
      connected: own !== undefined, mode: own ? mode[cameraMode(s)] : 'Free look', heading: (Math.atan2(forward.x, forward.y) / RAD + 360) % 360, pitch: Math.asin(Math.max(-1, Math.min(1, forward.z))) / RAD,
      fov: s.fov, radius, fogStart: start, fogEnd: end, maxZoom: Math.min(this.#maxZoom, this.maxTileZoom), zone: this.frame.zone, originMoves: Math.max(0, this.frame.version - 1),
    })
    const ended = performance.now()
    if (this.#lastFrame && now - this.#lastFrame < IDLE_MS / 2) this.stats.add(now - this.#lastFrame, ended - started)
    this.#lastFrame = now
  }

  /** The world's directions as the camera sees them, from 0, 0, 0. */
  #viewMatrix(camera: Camera, forward: Vec3): Mat4 {
    const view = lookAt({ x: 0, y: 0, z: 0 }, forward, { x: 0, y: 0, z: 1 })
    if (!camera.roll) return view
    const c = Math.cos(camera.roll * RAD)
    const s = Math.sin(camera.roll * RAD)
    return multiply([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], view)
  }

  #drawTraffic(own: View | undefined, center: LatLng, eye: Vec3, vp: Mat4, fov: number, smooth: boolean): void {
    const g = this.#gl.traffic
    const { planes } = useTraffic.getState()
    const { width, height, ratio } = this.#size
    g.begin()
    this.#aircraft = []
    this.#ownAlt = own?.tracker.z ?? 0
    if (planes.length) for (const air of sceneTraffic(planes, center, this.#settings.adsbSize, smooth, Date.now(), this.#ground.at)) {
      const p = this.frame.at(air.position)
      const away = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z)
      if (away < 1) continue
      g.add(facingCircle(p, air.radius, eye), eye, air.color, 3 * ratio)
      const on = toScreen(vp, { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z }, width, height)
      if (on) this.#aircraft.push({ air, ...on, radius: Math.max(LEAST_HIT, ((air.radius / away) * (height / 2)) / Math.tan(fov / 2)) })
    }
    g.end()
  }

  #drawFence(own: View | undefined): void {
    const f = this.#fence
    if (f.frame !== this.frame.version || (!f.complete && f.ground !== this.#ground.version)) {
      // before the ground is asked for: what it asks for may come at once
      Object.assign(f, { ground: this.#ground.version, frame: this.frame.version, complete: true, height: NaN })
      f.walls = f.corners.map((corners) => {
        const { lowest, complete } = lowestAlong(corners, this.#ground.at, this.#groundHeight)
        f.complete &&= complete
        return { lowest, points: corners.map((c) => this.frame.toLocal(c.lat, c.lng)) }
      })
    }
    const first = f.walls[0]?.points[0]
    const height = first ? wallHeight(Math.min(...f.walls.map((w) => w.lowest)), own?.tracker.z) : 0
    if (Math.abs(height - f.height) < 1) return
    f.height = height
    // about a point near them, as a float has no room for the distance to the zone's origin
    const o = first ? { x: first.x, y: first.y, z: 0 } : { x: 0, y: 0, z: 0 }
    this.#gl.walls.set(wallVertices(f.walls.map((w) => ({ ...w, points: w.points.map((p) => ({ x: p.x - o.x, y: p.y - o.y })) })), height), o)
  }

  /** The POIs, standing on the ground once it is known, and the rally points at their altitudes, in the 2D map's pictures. TP PointsOverlay.cs. */
  #drawPoints(own: View | undefined, reference: number | undefined, eye: Vec3, vp: Mat4, fov: number, view: Mat4): void {
    // the camera's right and up, from its view
    const right = { x: view[0]!, y: view[4]!, z: view[8]! }, up = { x: view[1]!, y: view[5]!, z: view[9]! }
    const { markers, atlas } = this.#gl
    const { width, height } = this.#size
    const size = this.#settings.markerSize
    const at = (p: LatLng, alt: number) => this.frame.at({ lat: p.lat, lng: p.lng, alt })
    const points = [
      ...this.#pois.flatMap((p) => {
        const ground = this.#ground.at(p.lat, p.lng), half = size * POI_SIZE
        return ground === undefined ? [] : [{ at: at(p, ground + half), half, area: atlas.poi(p.color ?? token('map.poi')), hit: { name: p.name } as PointHit }]
      }),
      ...this.#rally.flatMap((p, i) => (at0(p) ? [] : [{
        at: at(p, drawHeight({ ...p, kind: 'waypoint', label: '', onRoute: false }, reference, this.#ground.at)), half: size * RALLY_SIZE, area: areas.rally, hit: { name: `Rally point ${i + 1}`, alt: p.alt },
      }])),
    ].map((p) => ({ ...p, away: Math.hypot(p.at.x - eye.x, p.at.y - eye.y, p.at.z - eye.z) })).sort((a, b) => b.away - a.away)
    this.#marked = []
    for (const p of points) {
      const opacity = markerOpacity(own ? Math.hypot(p.at.x - own.tracker.x, p.at.y - own.tracker.y, p.at.z - own.tracker.z) : Math.hypot(p.at.x - eye.x, p.at.y - eye.y))
      if (opacity <= 0) continue
      markers.addFacing(p.area, p.at, eye, right, up, p.half, opacity)
      const on = toScreen(vp, { x: p.at.x - eye.x, y: p.at.y - eye.y, z: p.at.z - eye.z }, width, height)
      if (on) this.#marked.push({ hit: p.hit, ...on, radius: Math.max(8, ((p.half / p.away) * (height / 2)) / Math.tan(fov / 2)) })
    }
  }

  #points(selected: string | undefined): ScenePoint[] {
    if (selected === undefined) return []
    const v = useVehicles.getState().vehicles[selected]
    return [
      ...scenePoints(readField<LatLngAlt>('HomeLocation', selected), readField<LatLngAlt>('PlannedHomeLocation', selected), this.#items),
      ...targetPoints(readField<string>('mode', selected) ?? '', v?.guided, readField<LatLngAlt>('TargetLocation', selected), readField('HomeAlt', selected) ?? readField<LatLngAlt>('HomeLocation', selected)?.alt ?? 0),
    ]
  }
  #reference(selected: string | undefined): number | undefined {
    const home = readField<LatLngAlt>('HomeLocation', selected)
    return homeReference(at0(home) ? readField<LatLngAlt>('PlannedHomeLocation', selected) : home, this.#ground.at)
  }
  #target: { x: number; y: number; z: number } | undefined
  #drawMission(own: View | undefined, selected: string | undefined, eye: Vec3, now: number, vp: Mat4, fov: number, view: Mat4): void {
    const { plan, markers, home, lines } = this.#gl
    const { ratio } = this.#size
    const points = this.#points(selected)
    const reference = this.#reference(selected)
    const size = this.#settings.markerSize
    for (const b of [plan, markers, home, lines]) b.begin()

    const key = JSON.stringify([reference, points.filter((p) => p.onRoute)])
    if (key !== this.#plan.key || (!this.#plan.complete && this.#plan.version !== this.#ground.version)) {
      // before planLine asks: what it asks for may come at once
      const { version } = this.#ground
      this.#plan = { key, version, ...planLine(points, reference, this.#ground.at) }
    }
    plan.add(this.#plan.path.flatMap((p) => {
      const l = this.frame.at(p)
      return [l.x, l.y, l.z]
    }), eye, ink('map.scene.route'), 3 * ratio)

    const wpno = Math.round(readField('wpno', selected) ?? 0)
    const mode = readField<string>('mode', selected) ?? ''
    const target = navigationTarget(mode, wpno, points)
    this.#target = undefined
    const placed = points.map((p) => {
      const at = this.frame.at({ lat: p.lat, lng: p.lng, alt: drawHeight(p, reference, this.#ground.at) })
      if (p === target) this.#target = at
      return { p, at, away: Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z) }
    })
    // the vehicle the camera follows, or the middle of the view
    const near = own ? own.tracker : eye
    // The 2D map's markers (map/MissionLayer.tsx), to the camera as its rally points and POIs are: a waypoint in the color of its
    // kind or the theme's, the one flown to and where Guided goes in the active one, those before it done, and home in its square.
    // Only in Auto is a waypoint flown to (fly/map/MissionOnMap.tsx)
    const right = { x: view[0]!, y: view[4]!, z: view[8]! }, up = { x: view[1]!, y: view[5]!, z: view[9]! }
    const flying = mode.toLowerCase() === 'auto' && wpno > 0
    const style = missionStyle(), byKind = amount('map.waypoint.byKind') > 0
    // a mission's item in the color of its kind where the theme has markers so; that color stays on one that is flown to or done,
    // as the 2D map's style for it goes over its states'
    const kind = (command: number | undefined): string | undefined => (byKind && command !== undefined ? markerColor(markerStyle(command, style).marker) : undefined)
    this.#markers = false
    for (const { p, at } of placed.sort((a, b) => b.away - a.away)) {
      const opacity = markerOpacity(Math.hypot(at.x - near.x, at.y - near.y))
      if (opacity <= 0) continue
      this.#markers = true
      const q = p.kind === 'home' ? home : markers
      // where the vehicle says it is going, when that is no point of the mission nor Guided's: a dot of the active color
      if (p.kind === 'target' && !p.label) {
        q.addFacing(areas.waypoint, at, eye, right, up, size * WAYPOINT_SIZE * 0.4, opacity, ink('map.waypoint.active'))
        continue
      }
      const number = /^\d+$/.test(p.label) ? Number(p.label) : undefined
      const active = p.kind === 'guided' || p.kind === 'target' || (flying && number === wpno), done = flying && number !== undefined && number < wpno
      const half = size * WAYPOINT_SIZE * (active ? ACTIVE : 1), shape = p.kind === 'home' ? areas.home : areas.waypoint
      const fill = kind(p.kind === 'home' ? MAV_CMD.WAYPOINT : p.command) ?? token(active ? 'map.waypoint.active' : done ? 'map.waypoint.done' : 'map.waypoint.background')
      q.addFacing(shape, at, eye, right, up, half, opacity, ink(done ? 'map.waypoint.doneText' : 'map.waypoint.border'))
      q.addFacing(shape, at, eye, right, up, half * INNER, opacity, shade(fill))
      if (p.label) q.textFacing(p.label, at, eye, right, up, half * TEXT, opacity, ink(done ? 'map.waypoint.doneText' : 'map.waypoint.text'))
    }
    this.#drawPoints(own, reference, eye, vp, fov, view)
    for (const b of [plan, markers, home]) b.end()
  }

  #drawOwn(own: View, key: string, eye: Vec3, smooth: boolean): void {
    const s = this.#settings
    const { lines } = this.#gl
    const { ratio } = this.#size
    const t = own.tracker
    if (!s.fpv) {
      if (s.heading) lines.add(directionLine(t, t.yaw, t.pitch), eye, ink('map.vehicle.heading'), 1.5 * ratio)
      if (s.navBearing) lines.add(this.#target ? [t.x, t.y, t.z, this.#target.x, this.#target.y, this.#target.z] : directionLine(t, t.navBearing, t.pitch), eye, ink('map.scene.target'), 1.5 * ratio)
      if (s.gpsHeading) lines.add(directionLine(t, t.gpsHeading, 0), eye, ink('map.vehicle.course'), 1.5 * ratio)
      // a plane's only, as the 2D map has it
      if (s.turnRadius && isPlaneType(useVehicles.getState().vehicles[key]?.type ?? 0)) lines.add(turnArc(t, t.gpsHeading, readField('radius', key) ?? 0, t.pitch), eye, ink('map.vehicle.radius'), 2 * ratio)
    }
    if (s.trail && readField<boolean>('armed', key)) lines.add(own.trail.line(this.frame, t, smooth, this.#velocity(key)), eye, ink('map.scene.trail'), 5 * ratio, 144 / 255)
  }

  /** The followed vehicle solid, the others as the 2D map shows them, each in a ring with its system id above it. */
  #drawVehicles(own: View | undefined, eye: Vec3, now: number): ModelDraw[] {
    const s = this.#settings
    const { beacons } = this.#gl
    if (this.#ring !== s.color) this.#gl.atlas.ring = this.#ring = s.color
    const color = [...unit(readColor(s.color) ?? [255, 0, 0])] as [number, number, number]
    const out: ModelDraw[] = []
    const add = (v: View, opacity: number) => {
      const model = this.#model(v.scene.model)
      if (model) out.push({ model, matrix: modelMatrix(v.tracker, eye, s.scale), color, opacity })
    }
    beacons.begin()
    if (own && !s.fpv) add(own, 1)
    const style = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
    if (style !== 'Hidden') {
      const { vehicles } = useVehicles.getState()
      const others = [...this.#views].filter(([, v]) => v !== own).map(([key, v]) => ({ key, v, away: Math.hypot(v.tracker.x - eye.x, v.tracker.y - eye.y, v.tracker.z - eye.z) })).sort((a, b) => b.away - a.away)
      for (const { key, v, away } of others) {
        add(v, style === 'Transparent' ? FADED : 1)
        if (away < RING_NEAREST) continue
        for (let i = 0; i < PULSES; i++) {
          const { scale, opacity } = beaconPulse((now / PULSE_MS + i / PULSES) % 1)
          const half = ((s.markerSize * 60) / 150) * scale
          beacons.add(areas.ring, v.tracker, eye, [-half, -half, half, half], opacity)
        }
        // the text's lowest point is a third of its half height under its middle
        const label = s.markerSize * 0.2
        beacons.text(String(vehicles[key]?.sysid ?? ''), v.tracker, eye, label, s.markerSize * 0.06 + label * 0.32, 1)
      }
    }
    beacons.end()
    return out
  }
  #model(name: ModelName): BufferGeometry | undefined {
    const { stlPath } = this.#settings
    const key = stlPath ? `file:${stlPath}` : name
    const have = this.#models.get(key)
    if (have) return have === 'loading' ? undefined : have
    this.#models.set(key, 'loading')
    const load = stlPath ? desktop.call('file.read', { path: stlPath }).then(({ data }) => this.#sources.model({ data })) : this.#sources.model({ url: modelUrl(name) })
    load.then((g) => {
      if (this.#disposed) return g.dispose()
      this.#models.set(key, g)
      this.wake()
    }, (e: unknown) => {
      if (this.#disposed) return
      this.onProblem(e instanceof Error ? e.message : String(e))
      // TP goes on with the type's own when the file can't be used
      if (stlPath) this.#models.set(key, this.#models.get(name) ?? 'loading')
      if (stlPath && this.#models.get(key) === 'loading') void this.#sources.model({ url: modelUrl(name) }).then((g) => void this.#models.set(key, g))
    })
    return undefined
  }

  dispose(): void {
    if (this.#disposed) return
    this.stop()
    this.#disposed = true
    for (const off of this.#off) off()
    this.terrain.dispose()
    for (const g of new Set(this.#models.values())) if (g !== 'loading') g.dispose()
    this.#gl.dispose()
    this.#sources.stop()
    this.canvas.remove()
  }
}

/** The HUD's sky, half way to white. TP Map3D.SkyColors. */
const lighter = (name: TokenName) => ink(name).map((v) => v * 0.5 + 0.5) as [number, number, number]
const sky = () => ({ top: lighter('map.sky3d.top'), horizon: lighter('map.sky3d.horizon') })
const moved = (eye: Vec3): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -eye.x, -eye.y, -eye.z, 1]

/** Millimeters to the scene: turned nose up, rolled, pitched and turned to its heading. TP VehicleOverlay.DrawModel. */
export function modelMatrix(t: VehicleTracker, eye: Vec3, scale: number): Mat4 {
  const rot = (axis: 'x' | 'y' | 'z', deg: number): Mat4 => {
    const c = Math.cos(deg * RAD)
    const s = Math.sin(deg * RAD)
    return axis === 'x' ? [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1] : axis === 'y' ? [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1] : [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  }
  const k = scale / 1000
  const { roll, pitch, yaw, noseUp } = t.model
  const m = [rot('z', -yaw), rot('x', pitch), rot('y', roll), rot('x', noseUp)].reduce(multiply)
  const out = multiply(m, [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1])
  out[12] = t.x - eye.x
  out[13] = t.y - eye.y
  out[14] = t.z - eye.z
  return out
}
