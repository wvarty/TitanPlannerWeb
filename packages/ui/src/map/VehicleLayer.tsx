import { useEffect, useRef, useState } from 'react'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import { fastRef, readField, readParam, useSelectedKey, useSetting, useVehicleList } from '../stores/index.ts'
import { useMap } from './MapView.tsx'
import { vehicleShape } from './vehicle-shapes.ts'

const rad = Math.PI / 180
/** TP GMapMarkerBase: the length of a direction line, in pixels */
const LENGTH = 500
export const lineColors = { heading: '#FF4B3E', bearing: '#32D65C', course: '#000000', target: '#FF911B', radius: '#FF69B4' }

/**
 * Every vehicle with its lines, drawn over the map each frame something moved. TP GMapMarkerPlane and the rest: the
 * selected one has the lines; the others are drawn at half opacity without them, or not at all, by the InactiveDisplayStyle setting.
 */
export function VehicleLayer() {
  const map = useMap()
  const canvas = useRef<HTMLCanvasElement>(null)
  const vehicles = useVehicleList()
  const selected = useSelectedKey()
  const [heading] = useSetting('GMapMarkerBase_DisplayHeading', true)
  const [bearing] = useSetting('GMapMarkerBase_DisplayNavBearing', true)
  const [course] = useSetting('GMapMarkerBase_DisplayCOG', true)
  const [target] = useSetting('GMapMarkerBase_DisplayTarget', true)
  const [radius] = useSetting('GMapMarkerBase_DisplayRadius', true)
  const [others] = useSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
  const [length] = useSetting('GMapMarkerBase_length', LENGTH)
  const icon = useImage(useSetting('custom_aircraft_icon_image', '')[0])

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const paths = new Map<number, Path2D>()
    let frame = 0, last = ''
    const line = (deg: number, color: string) => {
      const at = (deg - map.getBearing()) * rad
      const x = Math.sin(at) * length, y = -Math.cos(at) * length
      for (const [w, c] of [[4, 'rgba(255,255,255,.35)'], [2, color]] as const) {
        ctx.lineWidth = w
        ctx.strokeStyle = c
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(x, y)
        ctx.stroke()
      }
    }
    const draw = (v: VehicleInfo) => {
      const f = fastRef(v.key).current
      if (!f || (f.lat === 0 && f.lng === 0)) return
      const on = v.key === selected
      if (!on && others === 'Hidden') return
      const p = map.project([f.lng, f.lat])
      ctx.save()
      ctx.translate(p.x, p.y)
      if (on || others === 'Normal') {
        if (heading) line(f.yaw, lineColors.heading)
        if (bearing) line(f.nav_bearing, lineColors.bearing)
        if (course && f.groundspeed > 0) line(f.groundcourse, lineColors.course)
        if (target) line(f.target_bearing, lineColors.target)
        if (radius) arc(f.groundcourse - map.getBearing(), readField('radius', v.key) ?? 0, f.lat)
      } else ctx.globalAlpha = 0.5
      // how near the vehicle lets others come, where it avoids them: warned of and then flown away from
      const px = pixels(f.lat)
      for (const [name, color] of [['AVD_W_DIST_XY', '#FF911B'], ['AVD_F_DIST_XY', '#FF4B3E']] as const) {
        const m = readParam(name, v.key)?.value ?? 0
        if (!(m > 0) || m * px < 20) continue
        ctx.strokeStyle = color
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(0, 0, m * px, 0, 2 * Math.PI)
        ctx.stroke()
      }
      ctx.save()
      ctx.rotate((f.yaw - map.getBearing()) * rad)
      let path = paths.get(v.type)
      if (!path) paths.set(v.type, (path = new Path2D(vehicleShape(v.type))))
      if (icon) {
        // TP: within 70 by 70, its shape kept
        const s = 70 / Math.max(icon.width, icon.height)
        ctx.drawImage(icon, (-icon.width * s) / 2, (-icon.height * s) / 2, icon.width * s, icon.height * s)
      } else {
        ctx.lineJoin = 'round'
        ctx.strokeStyle = '#000'
        ctx.lineWidth = 3.5
        ctx.stroke(path)
        ctx.fillStyle = '#fff'
        ctx.fill(path)
      }
      ctx.restore()
      if (vehicles.length > 1) {
        ctx.font = '700 12px "Open Sans", sans-serif'
        ctx.textAlign = 'center'
        ctx.lineWidth = 3
        ctx.strokeStyle = '#000'
        ctx.fillStyle = on ? '#3CC8FF' : '#fff'
        ctx.strokeText(String(v.sysid), 0, 36)
        ctx.fillText(String(v.sysid), 0, 36)
      }
      ctx.restore()
    }
    /** to a meter */
    const pixels = (lat: number) => (512 * 2 ** map.getZoom()) / (40075016.686 * Math.cos(lat * rad))
    /** Where the present turn leads over the next 100 m, as TP draws it. */
    const arc = (cog: number, r: number, lat: number) => {
      const px = pixels(lat)
      if (Math.abs(r) < 1 || (100 / Math.abs(r)) / rad < 1) return
      const R = Math.abs(r) * px, side = Math.sign(r)
      const cx = Math.cos(cog * rad) * R * side, cy = Math.sin(cog * rad) * R * side
      const from = Math.atan2(-cy, -cx)
      ctx.strokeStyle = lineColors.radius
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx, cy, R, from, from + side * Math.min(Math.PI * 2, 100 / Math.abs(r)), side < 0)
      ctx.stroke()
    }
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const { clientWidth: w, clientHeight: h } = el
      const c = map.getCenter()
      const now = [w, h, c.lng, c.lat, map.getZoom(), map.getBearing(), window.devicePixelRatio, ...vehicles.map((v) => {
        const f = fastRef(v.key).current
        return f && `${f.lat},${f.lng},${f.yaw},${f.groundcourse},${f.nav_bearing},${f.target_bearing}`
      })].join()
      if (now === last) return
      last = now
      const dpr = window.devicePixelRatio
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr)
        el.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      // the selected one last, over the others
      for (const v of vehicles) if (v.key !== selected) draw(v)
      const mine = vehicles.find((v) => v.key === selected)
      if (mine) draw(mine)
    }
    loop()
    return () => { cancelAnimationFrame(frame) }
  }, [map, vehicles, selected, heading, bearing, course, target, radius, others, length, icon])
  return <canvas ref={canvas} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}

function useImage(url: string): HTMLImageElement | undefined {
  const [image, setImage] = useState<HTMLImageElement>()
  useEffect(() => {
    setImage(undefined)
    if (!url) return
    const i = new Image()
    i.onload = () => { setImage(i) }
    i.src = url
    return () => { i.onload = null }
  }, [url])
  return image
}
