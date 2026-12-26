import { useEffect, useRef } from 'react'
import { LngLat } from 'maplibre-gl'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { depthRange, fit, fovFor, freeZoom, fromWheel, mapMode, setDriven, TILT, TRACKPAD, type MapMode } from '../../map/camera.ts'
import { useMap } from '../../map/MapView.tsx'
import { posesOf, type Pose } from '../../map/poses.ts'
import { away, blend, distanceOf, ease, eyeOf, onMap, zoomOf, type View } from '../../map/views.ts'
import { useMap3D } from '../../map3d/settings.ts'
import { readSetting } from '../../stores/index.ts'

const RAD = Math.PI / 180
/** The wheel's notch, in pixels */
const NOTCH = 100
/** how near the ground the camera may come, in meters */
const CLEAR = 0.3
/** how far the map is drawn, and how far ahead of a camera that looks level the middle of MapLibre's view is, in meters */
const FAR = 300_000, AHEAD = 600
/** a change of view takes this long, in ms; the map that follows a vehicle closes a gap to it with this time constant, in s */
/** how long the camera takes from one view to another, in ms */
export const FLIGHT = 1100
const CLOSES = 0.22
/** FPV looks at a point this far before the vehicle's nose, in meters: near, so that the way there from behind it is short */
const NOSE = 2
/**
 * Chase starts this many of the model's lengths behind the vehicle and this many degrees above it, so that the model is a
 * quarter of the picture's height; the wheel brings it as near and takes it as far as these, a tenth of the way with each
 * notch. A drag turns the camera about the vehicle by these degrees for a pixel, round it and up; two fingers by theirs.
 */
const BEHIND = 3.4, ABOVE = 5.7, NEAREST = 0.9, FARTHEST = 60, NOTCH_BY = 1.1, ROUND = 0.4, UP = 0.3, FINGERS = 0.7
/** how low under the vehicle and how high over it the chase camera goes, in degrees */
const LOWEST = -25, HIGHEST = 85
/** Where the chase camera is from the vehicle: how far, how far round from behind it, and how high, in degrees. */
interface Place { range: number; angle: number; lift: number }
/**
 * Follow turned on from further out than this zoom goes in to that one, over this long, in ms: the zooms as the map's bar has
 * them, one more than MapLibre's. From so far out the vehicle is a dot.
 */
const FOLLOW_UNDER = 14, FOLLOW_TO = 16, FOLLOW_MS = 1200
const rigged = (m: MapMode): boolean => m === 'chase' || m === 'fpv'
/** an angle as -180 to 180 degrees */
const signed = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180

/**
 * The map's camera in FLY. It goes with the vehicle in Chase, where a drag goes round it, the wheel comes closer and a double
 * click puts it behind again, and in FPV, rolled and pitched as the vehicle is (TP Scene/VehicleTracker.cs CameraRig,
 * Map3D.Input.cs). By the maintainer Chase starts at the same place behind the vehicle every time, by the model's size: TP
 * keeps the place it was left at in its Camera Dist and Camera Height. Between any of those and the free views it flies, the
 * view going over from the one into the other. And while Follow is on the free views keep the vehicle itself in the middle,
 * at its height: the map can be dragged away, and comes back when it is let go. By the maintainer: only the button ends that.
 */
export function Director({ vehicle, follow }: { vehicle: VehicleKey | undefined; follow: boolean }) {
  const map = useMap()
  const settings = useMap3D()
  const latest = useRef({ settings, vehicle, follow })
  useEffect(() => { latest.current = { settings, vehicle, follow } })
  useEffect(() => {
    const el = map.getCanvasContainer(), poses = posesOf(map)
    const handlers = [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.keyboard, map.boxZoom]
    const rest = { maxZoom: map.getMaxZoom(), maxPitch: map.getMaxPitch() }
    const height = () => map.getContainer().clientHeight || 1
    /** the model's length, in meters; before it is drawn, TP's models at their scale */
    const span = () => poses.spans.get(latest.current.vehicle ?? '') ?? latest.current.settings.scale * 1.4
    const behind = (): Place => ({ range: BEHIND * span(), angle: 0, lift: ABOVE })
    /** Round the vehicle and over it, as far as a drag of that many pixels goes. */
    const turn = (dx: number, dy: number) => { place = { ...place, angle: place.angle + dx * ROUND, lift: Math.max(LOWEST, Math.min(HIGHEST, place.lift + dy * UP)) } }
    const closer = (by: number) => { place = { ...place, range: Math.max(NEAREST * span(), Math.min(FARTHEST * span(), place.range * by)) } }
    let place = behind()
    /** a flight from a view, begun then; `moving`: it took over from one that was on its way, so it starts at speed and only slows in */
    let was = mapMode(map), flight: { from: View; start: number; moving: boolean } | undefined
    /** the view last put up while the camera is driven from here; none while the map has its own */
    let shown: View | undefined, driven = false
    /** how far the middle of the free view is from the vehicle, which goes to nothing; whether it is held to it */
    let gap = { lat: 0, lng: 0, alt: 0 }, held = false, last = 0
    /** whether Follow was on at the last look, so that it is known when a press turns it on; and a zoom on its way in */
    let followed = latest.current.follow, nearing: { from: number; start: number } | undefined

    /** The wheel and two fingers zoom about the middle, where the vehicle is, while it is followed (F-60). */
    const about = (middle: boolean) => {
      const options = middle ? { around: 'center' as const } : undefined
      // MapLibre's enable() leaves the wheel's as it is while it is enabled
      if (map.scrollZoom.isEnabled()) {
        map.scrollZoom.disable()
        map.scrollZoom.enable(options)
      }
      map.touchZoomRotate.enable(options)
      map.touchZoomRotate.disableRotation()
    }
    /** The map's own ways of moving it are off while the camera is driven; its limits are those of a camera that can be anywhere. */
    const drive = (on: boolean) => {
      if (driven === on) return
      driven = on
      setDriven(map, on)
      for (const h of handlers) {
        if (on) h.disable()
        else h.enable()
      }
      if (on) {
        map.stop()
        map.setMaxPitch(180)
        // low over the ground the middle of the view is a meter away
        map.setMaxZoom(32)
        map.setCenterClampedToGround(false)
        return
      }
      map.keyboard.disableRotation()
      map.setMaxZoom(rest.maxZoom)
      map.setMaxPitch(rest.maxPitch)
      depthRange(map, undefined)
      about(held)
    }
    const viewOf = (): View => {
      const c = map.getCenter(), fov = map.getVerticalFieldOfView()
      return { lat: c.lat, lng: c.lng, alt: map.getCenterElevation(), d: distanceOf(map.getZoom(), fov, c.lat, height()), bearing: map.getBearing(), pitch: map.getPitch(), roll: map.getRoll(), fov }
    }
    /**
     * Puts a view up. The middle of MapLibre's own view, by which it chooses the ground's detail near and far, is where the
     * look meets the ground, and no further than AHEAD or thrice the eye's height for a look that never does: at the vehicle, a
     * meter away, it drew the far hills now and then, and with its own choice for a level look, 10 km on, no ground at all. How
     * near the picture starts is set apart from that (depthRange).
     */
    const show = (v: View) => {
      const eye = eyeOf(v), slope = v.pitch - 90
      const under = map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0
      eye.alt = Math.max(eye.alt, under + CLEAR)
      const over = Math.max(1, eye.alt - under), most = Math.max(AHEAD, over * 3)
      const reach = slope < -0.5 ? Math.min(most, over / Math.sin(-slope * RAD)) : most
      const to = onMap(away(eye, v.bearing, Math.cos(slope * RAD) * reach))
      // with MapLibre's own start of the picture, not the last view's: see fit() (camera.ts)
      if (Math.abs(map.getVerticalFieldOfView() - v.fov) > 0.005) {
        depthRange(map, undefined)
        map.setVerticalFieldOfView(v.fov)
      }
      map.jumpTo({ ...map.calculateCameraOptionsFromTo(new LngLat(eye.lng, eye.lat), eye.alt, new LngLat(to.lng, to.lat), eye.alt + Math.sin(slope * RAD) * reach), bearing: v.bearing, pitch: v.pitch, roll: v.roll })
      depthRange(map, { near: Math.max(0.05, Math.min(v.d * 0.15, over * 0.3)), far: Math.max(FAR, v.d * 4) })
      shown = v
    }
    /** The view a mode has of a vehicle now. `from`: where a flight to it began, whose bearing the tilted view keeps. */
    const target = (m: MapMode, p: Pose, from?: View): View => {
      const s = latest.current.settings
      if (m === 'chase') {
        return { lat: p.lat, lng: p.lng, alt: p.alt, d: place.range, bearing: p.yaw + place.angle, pitch: 90 - place.lift, roll: 0, fov: s.fov }
      }
      if (m === 'fpv') {
        // a nose a little down is said as 355 degrees
        const nose = signed(p.pitch)
        return { ...away(p, p.yaw, Math.cos(nose * RAD) * NOSE), alt: p.alt + Math.sin(nose * RAD) * NOSE, d: NOSE, bearing: p.yaw, pitch: 90 + nose, roll: signed(p.roll), fov: s.fov }
      }
      // over the vehicle, at the zoom the map had: at its height while it is followed, else on the ground under it
      const pitch = m === '2d' ? 0 : TILT, fov = fovFor(pitch)
      const alt = latest.current.follow ? p.alt : map.queryTerrainElevation([p.lng, p.lat]) ?? 0
      return { lat: p.lat, lng: p.lng, alt, d: distanceOf(freeZoom(map) ?? map.getZoom(), fov, p.lat, height()), bearing: m === '2d' ? 0 : from?.bearing ?? map.getBearing(), pitch, roll: 0, fov }
    }
    /** The map has its own camera again, as the view is. */
    const land = (v: View | undefined) => {
      drive(false)
      held = latest.current.follow
      map.setCenterClampedToGround(!held)
      if (v) {
        map.setVerticalFieldOfView(v.fov)
        map.jumpTo({ center: [v.lng, v.lat], elevation: v.alt, zoom: zoomOf(v.d, v.fov, v.lat, height()), bearing: v.bearing, pitch: v.pitch, roll: 0 })
      }
      about(held)
      fit(map)
      gap = { lat: 0, lng: 0, alt: 0 }
      shown = flight = undefined
    }

    const off = poses.use((now) => {
      const m = mapMode(map), p = poses.get(latest.current.vehicle)
      const dt = last ? Math.min(1, (now - last) / 1000) : 0
      last = now
      if (m !== was) {
        // Between two free views the map tilts by itself (camera.ts); any other change is flown. One that comes while a flight is
        // on its way starts a new one from where the camera is: the old one's end has changed under it
        if (p && (rigged(m) || rigged(was) || flight)) {
          flight = { from: shown ?? viewOf(), start: now, moving: flight !== undefined }
          drive(true)
        }
        if (m === 'chase') place = behind()
        was = m
      }
      // the vehicle is gone: the map is left where it is
      if (!p) return void (driven && land(undefined))
      if (flight) {
        const k = Math.min(1, (now - flight.start) / FLIGHT)
        const v = blend(flight.from, target(m, p, flight.from), flight.moving ? 1 - (1 - k) ** 3 : ease(k))
        show(v)
        if (k < 1) return
        flight = undefined
        if (!rigged(m)) land(v)
        return
      }
      if (rigged(m)) return show(target(m, p))
      // a free view: held to the vehicle while Follow is on
      if (!latest.current.follow) {
        followed = false
        nearing = undefined
        if (held) {
          held = false
          map.setCenterClampedToGround(true)
          about(false)
        }
        return
      }
      const c = map.getCenter(), at = { lat: c.lat - p.lat, lng: c.lng - p.lng, alt: map.getCenterElevation() - p.alt }
      // just turned on, by its button
      if (!followed) {
        followed = true
        if (map.getZoom() + 1 < FOLLOW_UNDER) nearing = { from: map.getZoom(), start: now }
      }
      if (!held) {
        held = true
        map.setCenterClampedToGround(false)
        about(true)
        gap = at
      }
      // in the hand it goes where it is taken; let go, it comes back. A zoom of the person's own ends the one on its way in
      if (map.dragPan.isActive() || map.isZooming()) {
        if (map.isZooming()) nearing = undefined
        return void (gap = at)
      }
      let zoom: number | undefined
      if (nearing) {
        const k = Math.min(1, (now - nearing.start) / FOLLOW_MS)
        zoom = nearing.from + (FOLLOW_TO - 1 - nearing.from) * ease(k)
        if (k >= 1) nearing = undefined
      }
      const keeps = Math.exp(-dt / CLOSES)
      gap = { lat: gap.lat * keeps, lng: gap.lng * keeps, alt: gap.alt * keeps }
      // from more than a few screens away it is there at once: a first fix far from where the map was left is not flown to
      const pixels = (Math.hypot(gap.lat, gap.lng * Math.cos(p.lat * RAD)) * 111_320 * 512 * 2 ** map.getZoom()) / (40075016.686 * Math.cos(p.lat * RAD))
      if (pixels > 3 * Math.max(map.getContainer().clientWidth, height()) || (Math.hypot(gap.lat, gap.lng) < 1e-8 && Math.abs(gap.alt) < 0.02)) gap = { lat: 0, lng: 0, alt: 0 }
      if (zoom !== undefined || Math.abs(gap.lat - at.lat) > 1e-9 || Math.abs(gap.lng - at.lng) > 1e-9 || Math.abs(gap.alt - at.alt) > 0.01)
        map.jumpTo({ center: [p.lng + gap.lng, p.lat + gap.lat], elevation: p.alt + gap.alt, ...(zoom !== undefined && { zoom }) })
    })

    // Chase: a drag with the left or the middle button goes round the vehicle, the wheel comes closer, a double click goes behind
    // it again; on a trackpad two fingers go round it and a pinch comes closer, as they turn and zoom the free views
    let from: { x: number; y: number } | undefined
    const chasing = (e: Event) => mapMode(map) === 'chase' && e.target instanceof HTMLCanvasElement
    const down = (e: PointerEvent) => {
      if ((e.button !== 0 && e.button !== 1) || !chasing(e)) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      from = { x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent) => {
      if (!from) return
      turn(e.clientX - from.x, e.clientY - from.y)
      from = { x: e.clientX, y: e.clientY }
    }
    const up = () => { from = undefined }
    const wheel = (e: WheelEvent) => {
      if (!chasing(e)) return
      e.preventDefault()
      // a pinch says it is the wheel with Ctrl held, and by a few pixels
      if (e.ctrlKey || e.metaKey) return closer(Math.exp(e.deltaY * 0.01))
      // the fingers' own way is the other than the scroll's
      if (!fromWheel(e) && readSetting(TRACKPAD, true)) return turn(-e.deltaX * FINGERS, -e.deltaY * FINGERS)
      closer(NOTCH_BY ** (e.deltaY / NOTCH))
    }
    const again = (e: Event) => { if (chasing(e)) place = behind() }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('dblclick', again)
    return () => {
      off()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('dblclick', again)
      // the map is gone when the screen is
      try {
        if (driven) land(undefined)
        map.setCenterClampedToGround(true)
        about(false)
      } catch { /* gone */ }
    }
  }, [map])
  return null
}
