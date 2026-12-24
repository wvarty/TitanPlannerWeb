import { useEffect, useRef } from 'react'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import { fastRef, readField, readParam, useSelectedKey, useSetting, useVehicleList } from '../stores/index.ts'
import { useMap } from './MapView.tsx'
import { customMarker, vehicleMarker, type Line } from './vehicle-markers.ts'
import { useLook } from '../theme/theme.ts'
import { amount, faded, token, useTokens, type TokenName } from '../theme/tokens.ts'

const rad = Math.PI / 180
/** TP GMapMarkerBase: the length of a direction line, in pixels */
const LENGTH = 500
/** how far along it a direction line starts to fade out, 0 to 1 */
const FADE = 0.5
export const lineColors = { heading: 'map.vehicle.heading', bearing: 'map.vehicle.bearing', course: 'map.vehicle.course', target: 'map.vehicle.target', radius: 'map.vehicle.radius' } as const satisfies Record<Line, TokenName>

/** The arrow in place of a frame's picture, about its middle, as large as it is drawn at ARROW_SIZE pixels. */
const ARROW = 'M0 -17 L12 14 L0 7 L-12 14 Z', ARROW_SIZE = 34

const pictures = new Map<string, HTMLImageElement>()
/** counts the pictures that have come: the vehicles are drawn again with each */
let loaded = 0
function picture(url: string): HTMLImageElement {
  let i = pictures.get(url)
  if (!i) {
    pictures.set(url, (i = new Image()))
    i.onload = () => { loaded++ }
    i.src = url
  }
  return i
}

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
  const [own] = useSetting('custom_aircraft_icon_image', '')
  const arrows = useLook((s) => s.map.vehicle) === 'arrow'

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const arrow = new Path2D(ARROW)
    let frame = 0, last = '', tokens: object | undefined
    const line = (deg: number, name: TokenName) => {
      const color = token(name)
      const at = (deg - map.getBearing()) * rad
      const x = Math.sin(at) * length, y = -Math.cos(at) * length
      // TP's end at full strength; these fade out, as they point on and don't end there
      const fade = ctx.createLinearGradient(0, 0, x, y)
      fade.addColorStop(FADE, color)
      fade.addColorStop(1, faded(color, 0))
      ctx.lineWidth = 2
      ctx.strokeStyle = fade
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(x, y)
      ctx.stroke()
    }
    const draw = (v: VehicleInfo) => {
      const f = fastRef(v.key).current
      if (!f || (f.lat === 0 && f.lng === 0)) return
      const on = v.key === selected
      if (!on && others === 'Hidden') return
      const marker = own && picture(own).naturalWidth ? customMarker(own) : vehicleMarker(v)
      const has = (l: Line) => marker.lines.includes(l)
      const p = map.project([f.lng, f.lat])
      ctx.save()
      ctx.translate(p.x, p.y)
      if (on || others === 'Normal') {
        if (heading && has('heading')) line(f.yaw, lineColors.heading)
        if (bearing && has('bearing')) line(f.nav_bearing, lineColors.bearing)
        if (course && has('course') && f.groundspeed > 0) line(f.groundcourse, lineColors.course)
        if (target && has('target')) line(marker.steers ? f.nav_bearing : f.target_bearing, lineColors.target)
        if (radius && has('radius')) arc(f.groundcourse - map.getBearing(), readField('radius', v.key) ?? 0, f.lat)
      } else ctx.globalAlpha = 0.5
      // how near the vehicle lets others come, where it avoids them: warned of and then flown away from
      const px = pixels(f.lat)
      for (const [name, color] of [['AVD_W_DIST_XY', 'map.vehicle.avoidWarn'], ['AVD_F_DIST_XY', 'map.vehicle.avoidFail']] as const) {
        const m = readParam(name, v.key)?.value ?? 0
        if (!(m > 0) || m * px < 20) continue
        ctx.strokeStyle = token(color)
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(0, 0, m * px, 0, 2 * Math.PI)
        ctx.stroke()
      }
      ctx.save()
      if (!marker.upright) ctx.rotate((f.yaw - map.getBearing()) * rad)
      const i = picture(marker.image)
      if (arrows && marker.image !== own) {
        const size = amount('map.vehicle.arrowSize') / ARROW_SIZE
        ctx.scale(size, size)
        ctx.lineJoin = 'round'
        // its edge is 2 px at any size
        ctx.lineWidth = 2 / size
        ctx.strokeStyle = token('map.vehicle.arrowEdge')
        ctx.fillStyle = token('map.vehicle.arrow')
        ctx.fill(arrow)
        ctx.stroke(arrow)
      } else if (i.complete && i.naturalWidth) {
        // TP: the user's own within 70 by 70, its shape kept
        const s = marker.image === own ? 70 / Math.max(i.naturalWidth, i.naturalHeight) : 0
        const w = s ? i.naturalWidth * s : marker.width, h = s ? i.naturalHeight * s : marker.height
        ctx.drawImage(i, -w / 2, -h / 2, w, h)
      }
      ctx.restore()
      if (vehicles.length > 1) {
        ctx.font = `700 12px ${token('font.body')}`
        ctx.textAlign = 'center'
        ctx.lineWidth = 3
        ctx.strokeStyle = token('map.halo')
        ctx.fillStyle = token(on ? 'map.vehicle.numberActive' : 'map.vehicle.number')
        ctx.strokeText(String(v.sysid), 0, 48)
        ctx.fillText(String(v.sysid), 0, 48)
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
      ctx.strokeStyle = token(lineColors.radius)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx, cy, R, from, from + side * Math.min(Math.PI * 2, 100 / Math.abs(r)), side < 0)
      ctx.stroke()
    }
    const paint = () => {
      const { clientWidth: w, clientHeight: h } = el
      const c = map.getCenter()
      const now = [loaded, w, h, c.lng, c.lat, map.getZoom(), map.getBearing(), window.devicePixelRatio, ...vehicles.map((v) => {
        const f = fastRef(v.key).current
        return f && `${f.lat},${f.lng},${f.yaw},${f.groundcourse},${f.nav_bearing},${f.target_bearing}`
      })].join()
      const { all } = useTokens.getState()
      if (now === last && all === tokens) return
      last = now
      tokens = all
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
    const loop = () => {
      frame = requestAnimationFrame(loop)
      paint()
    }
    loop()
    // The map takes a drag in its own turn of a frame, which comes after this one's: drawn again as the map is, the vehicle keeps
    // its place on the ground and is not a frame behind it
    map.on('render', paint)
    return () => {
      cancelAnimationFrame(frame)
      map.off('render', paint)
    }
  }, [map, vehicles, selected, heading, bearing, course, target, radius, others, length, own, arrows])
  return <canvas ref={canvas} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}
