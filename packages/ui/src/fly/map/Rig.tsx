import { useEffect, useRef } from 'react'
import { LngLat } from 'maplibre-gl'
import type { VehicleKey } from '@tpn/core/api/link.ts'
import { dragged, zoomed, type CameraPlacement } from '@tpn/core/map3d/camera.ts'
import { depthRange, freeZoom, mapMode, settle } from '../../map/camera.ts'
import { useMap } from '../../map/MapView.tsx'
import { posesOf } from '../../map/poses.ts'
import { keys, useMap3D } from '../../map3d/settings.ts'
import { writeSetting } from '../../stores/index.ts'

const RAD = Math.PI / 180
/** The wheel's notch, in pixels */
const NOTCH = 100
/** how near the ground the camera may come, in meters */
const CLEAR = 0.3
/** how far the map is drawn, and how far ahead of the camera the middle of MapLibre's view is, in meters */
const FAR = 300_000, AHEAD = 600

/**
 * The camera goes with the vehicle: behind it in Chase, where a drag goes round it and the wheel comes closer, or from it in
 * FPV, rolled and pitched as it is. TP Scene/VehicleTracker.cs CameraRig, Map3D.Input.cs; the place it is left at is kept
 * under TP's settings.
 */
export function Rig({ vehicle, mode }: { vehicle: VehicleKey | undefined; mode: 'chase' | 'fpv' }) {
  const map = useMap()
  const settings = useMap3D()
  const latest = useRef(settings)
  useEffect(() => { latest.current = settings })
  useEffect(() => {
    if (vehicle === undefined) return
    const el = map.getCanvasContainer()
    const before = { zoom: map.getZoom(), fov: map.getVerticalFieldOfView(), maxZoom: map.getMaxZoom(), maxPitch: map.getMaxPitch() }
    const first = latest.current
    let place: CameraPlacement = { distance: first.cameraDist, height: first.cameraHeight, angle: first.cameraAngle }
    map.stop()
    map.setMaxPitch(180)
    // low over the ground the middle of the view is a meter away
    map.setMaxZoom(32)
    map.setCenterClampedToGround(false)
    for (const h of [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.keyboard, map.boxZoom]) h.disable()

    let last: { x: number; y: number } | undefined
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || mode !== 'chase' || !(e.target instanceof HTMLCanvasElement)) return
      el.setPointerCapture(e.pointerId)
      last = { x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent) => {
      if (!last) return
      place = dragged(place, e.clientX - last.x, e.clientY - last.y)
      last = { x: e.clientX, y: e.clientY }
    }
    const save = () => {
      const s = latest.current
      for (const [name, value, was] of [['cameraDist', place.distance, s.cameraDist], ['cameraHeight', place.height, s.cameraHeight], ['cameraAngle', place.angle, s.cameraAngle]] as const)
        if (value !== was) writeSetting(keys[name], Math.round(value * 1000) / 1000)
    }
    const up = () => {
      if (last) save()
      last = undefined
    }
    let saving: ReturnType<typeof setTimeout> | undefined
    const wheel = (e: WheelEvent) => {
      if (mode !== 'chase' || !(e.target instanceof HTMLCanvasElement)) return
      e.preventDefault()
      place = zoomed(place, -e.deltaY / NOTCH, latest.current.scale * 1.2)
      clearTimeout(saving)
      saving = setTimeout(save, 500)
    }
    // TP: a double click puts the camera behind the vehicle again
    const behind = () => {
      place = { ...place, angle: 0 }
      save()
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('dblclick', behind)

    const poses = posesOf(map)
    const off = poses.use(() => {
      const p = poses.get(vehicle)
      if (!p) return
      const s = latest.current
      if (map.getVerticalFieldOfView() !== s.fov) map.setVerticalFieldOfView(s.fov)
      const away = (from: { lat: number; lng: number }, bearing: number, meters: number) =>
        ({ lat: from.lat + (Math.cos(bearing * RAD) * meters) / 111_320, lng: from.lng + (Math.sin(bearing * RAD) * meters) / (111_320 * Math.cos(from.lat * RAD)) })
      /**
       * The camera at a place, looking along a bearing and a slope. The middle of MapLibre's view, by which it chooses the
       * ground's detail near and far, is put AHEAD meters along the look, above the ground: at the vehicle itself, a meter
       * away, it drew the far hills now and then; with its own choice for a level look, 10 km on, it drew no ground at all.
       * How near the picture starts is set apart from that (depthRange).
       */
      const look = (eye: { lat: number; lng: number; alt: number }, bearing: number, slope: number, roll: number, near: number) => {
        const under = map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0
        const reach = slope < 0 ? Math.max(near * 4, Math.min(AHEAD, (0.8 * (eye.alt - under)) / Math.sin(-slope * RAD))) : AHEAD
        const to = away(eye, bearing, Math.cos(slope * RAD) * reach)
        map.jumpTo({ ...map.calculateCameraOptionsFromTo(new LngLat(eye.lng, eye.lat), eye.alt, new LngLat(to.lng, to.lat), eye.alt + Math.sin(slope * RAD) * reach), roll })
        depthRange(map, { near, far: FAR })
      }
      if (mode === 'chase') {
        const distance = Math.max(place.distance, s.scale * 1.2)
        const eye = { ...away(p, p.yaw + place.angle + 180, distance), alt: p.alt + place.height }
        const ground = map.queryTerrainElevation([eye.lng, eye.lat])
        if (ground !== null) eye.alt = Math.max(eye.alt, ground + CLEAR)
        return look(eye, p.yaw + place.angle, Math.atan2(p.alt - eye.alt, distance) / RAD, 0, Math.max(0.05, distance * 0.15))
      }
      const ground = map.queryTerrainElevation([p.lng, p.lat])
      look({ lat: p.lat, lng: p.lng, alt: Math.max(p.alt, (ground ?? p.alt) + CLEAR) }, p.yaw, p.pitch, p.roll, 0.5)
    })
    return () => {
      off()
      clearTimeout(saving)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('dblclick', behind)
      // the map is gone when the screen is
      try {
        for (const h of [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.keyboard, map.boxZoom]) h.enable()
        map.touchZoomRotate.disableRotation()
        map.keyboard.disableRotation()
        const p = poses.get(vehicle)
        depthRange(map, undefined)
        map.setCenterClampedToGround(true)
        // the middle of the view is on the ground again, and said to be: left in the air, MapLibre would bring it down later and
        // keep the camera where it was, at another zoom
        const center = p ? ([p.lng, p.lat] as [number, number]) : map.getCenter().toArray()
        map.jumpTo({ center, elevation: map.queryTerrainElevation(center) ?? 0, zoom: Math.min(before.zoom, before.maxZoom), roll: 0, pitch: Math.min(map.getPitch(), before.maxPitch) })
        map.setMaxZoom(before.maxZoom)
        map.setMaxPitch(before.maxPitch)
        // not on the way from Chase to FPV or back
        if (mapMode(map) === '2d' || mapMode(map) === '3d') settle(map, false, true, freeZoom(map) ?? before.zoom)
      } catch { /* gone */ }
    }
  }, [map, vehicle, mode])
  return null
}
