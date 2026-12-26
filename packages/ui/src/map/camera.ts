/**
 * How the one map is looked at. It is always the 3D map, with the ground's heights and everything on it at its own: 2D is its
 * camera straight above, 3D the camera at a tilt, and in Chase and FPV it goes with a vehicle. By the maintainer (F-80): TP has
 * a 2D map and a 3D map apart. The mouse and the trackpad turn it as Blender's do, and as in Blender the view from above is all
 * but without perspective, so that what is high up is over its place on the ground there.
 */
import { named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'
import { useSyncExternalStore } from 'react'
import type { Map as GlMap, SkySpecification } from 'maplibre-gl'
import { readSetting } from '../stores/index.ts'
import { isTouch } from '../stores/form.ts'
import { onSettings } from '../stores/settings.ts'
import { rgbOf, type TokenName } from '../theme/tokens.ts'
import { keepAround, type Eye } from './around.ts'
import { addClouds } from './clouds.ts'
import { useMap } from './MapView.tsx'
import { setTerrain } from './terrain.ts'
import { distanceOf, ease, eyeOf } from './views.ts'

/** from above; from the side, free; behind the vehicle; from the vehicle */
export type MapMode = '2d' | '3d' | 'chase' | 'fpv'
/** where the 3D button tilts the map to, and how far a person can, in degrees from straight down */
export const TILT = 50, MAX_PITCH = 80
/** the camera's angle of view from above, MapLibre's own at a tilt, and the tilt by which it has gone from the one to the other */
const FLAT_FOV = 2, FOV = 36.87, FULL = 25
/**
 * From further out than this zoom, as the map's bar has it, the map is seen from above only: tilted, the whole world is a slab
 * with the sky round it, and its edges walls. By the maintainer.
 */
const FLAT_UNDER = 10
const farOut = (map: GlMap): boolean => map.getZoom() + 1 < FLAT_UNDER
/** degrees for a pixel dragged with the middle button, and for one of two fingers */
const TURN = 0.3, FINGERS = 0.25
/** the setting that has two fingers on a trackpad turn the map: on until turned off */
export const TRACKPAD = 'Map_TrackpadControls'

interface Camera {
  mode: MapMode
  heard: Set<() => void>
  /** the zoom it had before it went with a vehicle, to which it comes back */
  zoom?: number
  /** something else puts the camera where it is, every frame: a flight from one view into another */
  driven?: boolean
}
const cameras = new WeakMap<GlMap, Camera>()
const cameraOf = (map: GlMap): Camera => {
  let c = cameras.get(map)
  if (!c) cameras.set(map, (c = { mode: '2d', heard: new Set() }))
  return c
}
export const mapMode = (map: GlMap): MapMode => cameraOf(map).mode
const free = (map: GlMap): boolean => mapMode(map) === '2d' || mapMode(map) === '3d'

/**
 * The setting for how much of the way to the horizon is in haze, in percent: 100 has it over the last three tenths of the
 * ground, as TP's 3D map has its own; 0 has none. By the maintainer half of that until it is changed, so that twice as much is
 * clear.
 */
export const HAZE = 'Map_Haze', HAZE_DEFAULT = 50
/** 0 for none to 1 for all of it */
export const haze = (): number => Math.min(1, Math.max(0, readSetting(HAZE, HAZE_DEFAULT) / 100))
/** The HUD's sky, half way to white, as the 3D map had it. TP Map3D.SkyColors. */
const lighter = (name: TokenName): string => `rgb(${rgbOf(name).map((v) => Math.round(v * 0.5 + 127.5)).join(' ')})`
export const sky = (): SkySpecification => ({
  'sky-color': lighter('map.sky3d.top'), 'horizon-color': lighter('map.sky3d.horizon'), 'fog-color': lighter('map.sky3d.horizon'),
  'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 1 - 0.3 * haze(), 'atmosphere-blend': 0,
})

/**
 * From how near to how far the map draws, in MapLibre's own measure, a pixel at the middle of the view; none is MapLibre's own.
 * Its own starts at a fiftieth of the screen's height before the eye: hundreds of meters when the middle of the view is far
 * ahead, as it is for a camera that looks level, where the vehicle in front of it and the ground under it would not be drawn;
 * and too coarse a depth from as far above as the view without perspective is. MapLibre has no call for it, so its camera's
 * state is changed as its own code does (maplibre-gl 6.22 Camera.applyStateChange, nearFarZOverride); without that the map is
 * as it was.
 */
function depthPixels(map: GlMap, range: { near: number; far: number } | undefined): void {
  const camera = (map as unknown as { _camera?: { applyStateChange?(change: (view: { nearFarZOverride?: unknown }) => object): void } })._camera
  if (typeof camera?.applyStateChange !== 'function') return
  try {
    camera.applyStateChange((view) => (range || view.nearFarZOverride ? { ...view, nearFarZOverride: range ? { nearZ: range.near, farZ: range.far } : null } : view))
  } catch { /* another MapLibre */ }
}
/** The same in meters, for a camera that goes with a vehicle. */
export function depthRange(map: GlMap, range: { near: number; far: number } | undefined): void {
  const each = (512 * 2 ** map.getZoom()) / (40075016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180))
  depthPixels(map, range && { near: range.near * each, far: range.far * each })
}

/**
 * The camera's angle of view for its tilt: all but none from above, MapLibre's own from FULL degrees on, the scale at the
 * middle staying as it is. From above the picture then starts well before the ground and ends well behind it.
 */
/** Where the map's camera is: its place, and meters above sea level. */
export function cameraEye(map: GlMap): { lat: number; lng: number; alt: number } {
  const c = map.getCenter(), fov = map.getVerticalFieldOfView()
  return eyeOf({ lat: c.lat, lng: c.lng, alt: map.getCenterElevation(), d: distanceOf(map.getZoom(), fov, c.lat, map.getContainer().clientHeight || 1), bearing: map.getBearing(), pitch: map.getPitch(), roll: 0, fov })
}
/** How many of the screen's pixels a meter is at a place, seen square on: by how far it is from the camera, whichever side of it. */
export function pixelsPerMeter(map: GlMap, at: { lat: number; lng: number; alt: number }): number {
  const eye = cameraEye(map), rad = Math.PI / 180
  const far = Math.hypot((at.lat - eye.lat) * 111_320, (at.lng - eye.lng) * 111_320 * Math.cos(at.lat * rad), at.alt - eye.alt)
  return (map.getContainer().clientHeight || 1) / 2 / (Math.tan((map.getVerticalFieldOfView() * rad) / 2) * Math.max(far, 0.01))
}
/** While a camera is driven its angle of view and depth are the driver's. */
export const setDriven = (map: GlMap, on: boolean): void => { cameraOf(map).driven = on }
export const fovFor = (pitch: number): number => FLAT_FOV + (FOV - FLAT_FOV) * Math.min(1, Math.max(0, pitch) / FULL)
export function fit(map: GlMap): void {
  if (!free(map) || cameraOf(map).driven) return
  const pitch = map.getPitch(), fov = fovFor(pitch)
  // Where the picture starts is by how far the camera is, which is by its angle: with another angle the start that was set is
  // somewhere else, under the ground for a camera that has come much nearer, and MapLibre takes a camera whose picture starts
  // in the ground out of it by zooming out, and says nothing (6.22 raiseCameraByPitchAndZoom). So the angle is changed with
  // MapLibre's own start, and the map's is set for it after.
  if (Math.abs(map.getVerticalFieldOfView() - fov) > 0.01) {
    depthPixels(map, undefined)
    map.setVerticalFieldOfView(fov)
  }
  const away = map.getContainer().clientHeight / 2 / Math.tan((fov * Math.PI) / 360)
  depthPixels(map, pitch < FULL ? { near: away * 0.3, far: away * 4 } : undefined)
}
/**
 * The camera for the ground that is kept loaded round it (around.ts). From above the map's own is all but without perspective
 * and far up, where everything round it would be as near as what is in view: there it is the camera the tilted view of this
 * zoom has, which a tilt brings, and the ground is kept four times as far round it as that camera is up: several times what
 * the tilt of the 3D view shows, and not the hundred kilometers to a horizon that is not looked at, with their heights to
 * fetch. Not on a phone or a tablet, which have no memory for it.
 */
function eyeFor(map: GlMap): Eye | undefined {
  if (isTouch()) return undefined
  const c = map.getCenter(), high = map.getContainer().clientHeight || 1, fov = Math.max(map.getVerticalFieldOfView(), FOV)
  const eye = eyeOf({ lat: c.lat, lng: c.lng, alt: map.getCenterElevation(), d: distanceOf(map.getZoom(), fov, c.lat, high), bearing: map.getBearing(), pitch: map.getPitch(), roll: 0, fov })
  const height = Math.max(2, eye.alt - (map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0))
  return { lat: eye.lat, lng: eye.lng, height, scale: high / 2 / Math.tan((fov * Math.PI) / 360), ...(mapMode(map) === '2d' && { within: Math.round(height * 4) }) }
}
/** A map that can be tilted has its terrain and sky from the start, and its camera's angle follows its tilt. */
export function dress(map: GlMap): void {
  setTerrain(map, true)
  keepAround(map, () => eyeFor(map))
  map.setSky(sky())
  addClouds(map)
  // the haze is a setting
  let was = haze()
  const off = onSettings(() => {
    if (was === (was = haze())) return
    try { map.setSky(sky()) } catch { /* gone */ }
  })
  map.once('remove', off)
  map.on('pitch', () => fit(map))
  map.on('resize', () => fit(map))
  // zoomed out past the line while tilted, it levels; not on its own way in from there
  map.on('zoom', () => { if (mapMode(map) === '3d' && farOut(map) && !glides.has(map) && !cameraOf(map).driven) setMapMode(map, '2d') })
  fit(map)
}
function note(map: GlMap, mode: MapMode): void {
  const c = cameraOf(map)
  if (c.mode === mode) return
  c.mode = mode
  for (const h of c.heard) h()
}

/**
 * Between the two free views the map tilts here. A change to or from a camera that goes with a vehicle is flown by what drives
 * that one (fly/map/Director.tsx), from the view as it is into the other.
 */
export function setMapMode(map: GlMap, mode: MapMode): void {
  const was = mapMode(map)
  if (was === mode) return
  const rig = (m: MapMode) => m === 'chase' || m === 'fpv'
  if (!rig(was) && rig(mode)) cameraOf(map).zoom = map.getZoom()
  note(map, mode)
  // not while the camera is flown: what flies it takes it to the new view from where it is
  if (!rig(was) && !rig(mode) && !cameraOf(map).driven) settle(map)
}
/** The zoom the map had before its camera went with a vehicle. */
export const freeZoom = (map: GlMap): number | undefined => cameraOf(map).zoom
const glides = new WeakMap<GlMap, number>()
const halt = (map: GlMap): void => {
  cancelAnimationFrame(glides.get(map) ?? 0)
  glides.delete(map)
}
/**
 * Tilts and turns the map over a while. Not MapLibre's own easing: the map that follows a vehicle is put in its place every
 * frame, which ends that one.
 */
function glide(map: GlMap, to: { pitch: number; bearing?: number; zoom?: number | undefined }, ms: number): void {
  halt(map)
  const from = { pitch: map.getPitch(), bearing: map.getBearing(), roll: map.getRoll(), zoom: map.getZoom() }
  const turn = to.bearing === undefined ? 0 : ((to.bearing - from.bearing + 540) % 360) - 180
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / ms)), k = ease(t)
    try {
      map.jumpTo({ pitch: from.pitch + (to.pitch - from.pitch) * k, bearing: from.bearing + turn * k, roll: from.roll * (1 - k), ...(to.zoom !== undefined && { zoom: from.zoom + (to.zoom - from.zoom) * k }) })
    } catch { return }
    if (t < 1) return void glides.set(map, requestAnimationFrame(step))
    glides.delete(map)
  }
  glides.set(map, requestAnimationFrame(step))
}
/** Turns a free view north up, at the tilt it has. */
export function faceNorth(map: GlMap): void {
  if (free(map)) glide(map, { pitch: map.getPitch(), bearing: 0 }, 700)
}
/** Tilts the map to where its free view has it at rest: level and north up for 2D, at a tilt for 3D. */
export function settle(map: GlMap): void {
  fit(map)
  if (mapMode(map) === '2d') glide(map, { pitch: 0, bearing: 0 }, 900)
  // from too far out for it, it comes in as it tilts
  else if (mapMode(map) === '3d') glide(map, { pitch: TILT, zoom: farOut(map) ? FLAT_UNDER - 1 : undefined }, 900)
}

/** Turns the map about its middle. From above, that makes it the 3D view; turned all the way down again, it is the 2D one. */
function orbit(map: GlMap, bearing: number, pitch: number): void {
  halt(map)
  // from far out it turns and does not tilt
  const to = farOut(map) ? 0 : Math.max(0, Math.min(MAX_PITCH, map.getPitch() + pitch))
  if (mapMode(map) === '2d' && to > 0) note(map, '3d')
  else if (mapMode(map) === '3d' && to === 0) note(map, '2d')
  map.jumpTo({ bearing: map.getBearing() + bearing, pitch: to })
}

/** A mouse's wheel turns by notches of 120; two fingers on a trackpad by anything. */
export const fromWheel = (e: WheelEvent): boolean => {
  const { wheelDeltaX = 0, wheelDeltaY = 0 } = e as WheelEvent & { wheelDeltaX?: number; wheelDeltaY?: number }
  const turned = wheelDeltaY || wheelDeltaX
  return e.deltaMode !== 0 || (turned !== 0 && turned % 120 === 0)
}

/**
 * Blender's ways of moving a view. The middle button turns it, with Shift it moves it and with Ctrl it zooms; two fingers on a
 * trackpad turn it, with Shift they move it, and a pinch or Ctrl zooms. The left button moves the map and the wheel zooms, as
 * they did. Not while the camera goes with a vehicle.
 */
export function blenderControls(map: GlMap): () => void {
  const el = map.getCanvasContainer()
  let last: { x: number; y: number } | undefined
  const down = (e: PointerEvent) => {
    if (e.button !== 1 || !free(map)) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    map.stop()
    last = { x: e.clientX, y: e.clientY }
  }
  const move = (e: PointerEvent) => {
    if (!last) return
    const dx = e.clientX - last.x, dy = e.clientY - last.y
    last = { x: e.clientX, y: e.clientY }
    if (e.shiftKey) map.panBy([-dx, -dy], { animate: false })
    else if (e.ctrlKey || e.metaKey) map.setZoom(map.getZoom() - dy * 0.01)
    else orbit(map, dx * TURN, -dy * TURN)
  }
  const up = () => { last = undefined }
  // the middle button's own: Windows scrolls by it, Linux pastes
  const mouse = (e: MouseEvent) => { if (e.button === 1) e.preventDefault() }
  const wheel = (e: WheelEvent) => {
    if (fromWheel(e) || e.ctrlKey || e.metaKey || !readSetting(TRACKPAD, true) || !free(map)) return
    e.preventDefault()
    e.stopPropagation()
    map.stop()
    // the fingers' own way is the other than the scroll's
    if (e.shiftKey) map.panBy([e.deltaX, e.deltaY], { animate: false })
    else orbit(map, -e.deltaX * FINGERS, e.deltaY * FINGERS)
  }
  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('mousedown', mouse)
  el.addEventListener('auxclick', mouse)
  // before MapLibre's own, which would zoom by it
  el.addEventListener('wheel', wheel, { capture: true, passive: false })
  return () => {
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    el.removeEventListener('mousedown', mouse)
    el.removeEventListener('auxclick', mouse)
    el.removeEventListener('wheel', wheel, { capture: true })
  }
}

/** How the map around this component is looked at, and the way to change it. */
export function useMapMode(): [MapMode, (mode: MapMode) => void] {
  const map = useMap()
  const mode = useSyncExternalStore((heard) => {
    const c = cameraOf(map)
    c.heard.add(heard)
    return () => { c.heard.delete(heard) }
  }, () => mapMode(map))
  return [mode, (m) => {
    if (m !== mapMode(map)) track(named('map', m, 'view_chosen'))
    setMapMode(map, m)
  }]
}
