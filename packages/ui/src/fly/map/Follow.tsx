import { useEffect, useRef } from 'react'
import type { VehicleKey } from '@tpn/core/api/link.ts'
import { useMap } from '../../map/MapView.tsx'
import { posesOf } from '../../map/poses.ts'
import { fastRef, readSetting } from '../../stores/index.ts'
import { follow, type Glide } from './glide.ts'

/** Keeps the vehicle in the middle: the map glides at its pace. TP FlightData.cs AutoPanTick. Dragging the map ends it. */
export function Follow({ vehicle, on, onDragged }: { vehicle: VehicleKey | undefined; on: boolean; onDragged(): void }) {
  const map = useMap()
  const dragged = useRef(onDragged)
  useEffect(() => { dragged.current = onDragged })
  useEffect(() => {
    const drag = () => { dragged.current() }
    map.on('dragstart', drag)
    return () => { map.off('dragstart', drag) }
  }, [map])
  useEffect(() => {
    if (!on || vehicle === undefined) return
    const state: Glide = { fix: undefined, since: 0, last: 0 }
    // after the vehicles' places of this frame are worked out: with Smooth Movement the map follows the eased one, which the
    // vehicle is drawn at, and not its last fix
    const poses = posesOf(map)
    const off = poses.use((now) => {
      const fix = fastRef(vehicle).current
      const eased = readSetting('map3d_smooth_movement', true) ? poses.get(vehicle) : undefined
      const f = fix && eased ? { ...fix, lat: eased.lat, lng: eased.lng } : fix
      if (!f || (f.lat === 0 && f.lng === 0) || map.isZooming() || map.dragPan.isActive()) return
      const { clientWidth: width, clientHeight: height } = map.getContainer()
      if (!width || !height) return
      const step = follow(state, f, now, { width, height }, (p) => map.project([p.lng, p.lat]), map.getBearing())
      if ('jump' in step) map.jumpTo({ center: [step.jump.lng, step.jump.lat] })
      else if (Math.abs(step.x) > 0.02 || Math.abs(step.y) > 0.02) {
        map.jumpTo({ center: map.unproject([width / 2 + step.x, height / 2 + step.y]) })
      }
    })
    return off
  }, [map, vehicle, on])
  // The vehicle is in the middle and stays there as the map is zoomed: the wheel and two fingers zoom about the middle while it
  // is followed, and about the pointer otherwise. By the maintainer; TP's zoom is always about the pointer (F-60).
  useEffect(() => {
    if (!on || vehicle === undefined) return
    const about = (middle: boolean) => {
      const options = middle ? { around: 'center' as const } : undefined
      // MapLibre's enable() leaves the wheel's as it is while it is enabled
      if (map.scrollZoom.isEnabled()) {
        map.scrollZoom.disable()
        map.scrollZoom.enable(options)
      }
      map.touchZoomRotate.enable(options)
    }
    about(true)
    return () => {
      // the map is gone when the screen is
      try { about(false) } catch { /* gone */ }
    }
  }, [map, vehicle, on])
  return null
}

/** Turns the map so that the vehicle's nose is up. TP setMapBearing: whole degrees, and not with more than one vehicle connected. */
export function Rotate({ vehicle }: { vehicle: VehicleKey }) {
  const map = useMap()
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick)
      const f = fastRef(vehicle).current
      if (!f || map.isZooming() || map.dragPan.isActive()) return
      const to = Math.trunc((f.yaw + 360) % 360)
      if (Math.abs(((map.getBearing() - to + 540) % 360) - 180) > 0.5) map.setBearing(to)
    })
    return () => {
      cancelAnimationFrame(frame)
      // the map is gone when the screen is
      try { map.setBearing(0) } catch { /* gone */ }
    }
  }, [map, vehicle])
  return null
}
