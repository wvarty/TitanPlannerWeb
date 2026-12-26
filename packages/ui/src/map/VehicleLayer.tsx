import { useEffect, useRef } from 'react'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import { fastRef, useSelectedKey, useSetting, useVehicleList } from '../stores/index.ts'
import { useMap } from './MapView.tsx'
import { baseOf, posesOf } from './poses.ts'
import { project3 } from './scene3d.ts'
import { customMarker, vehicleMarker, type Line } from './vehicle-markers.ts'
import { useLook } from '../theme/theme.ts'
import { amount, token, useTokens, type TokenName } from '../theme/tokens.ts'

const rad = Math.PI / 180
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
/** Whether the vehicles are pictures over the map and not models in it: the theme has an arrow for them, or the person a picture of their own. */
export function useFlatVehicles(): boolean {
  const [own] = useSetting('custom_aircraft_icon_image', '')
  return (useLook((s) => s.map.vehicle) === 'arrow') || own !== ''
}

/**
 * What is drawn over the map for the vehicles, each where it is on the screen at its height: its number, while several are
 * connected, and its picture where the theme has an arrow for it or the person chose one of their own (TP's
 * custom_aircraft_icon). Otherwise a vehicle is a model in the map's own picture, with its lines (ModelLayer.tsx). TP
 * GMapMarkerPlane and the rest; the others are at half opacity, or not there, by the InactiveDisplayStyle setting.
 */
export function VehicleLayer() {
  const map = useMap()
  const canvas = useRef<HTMLCanvasElement>(null)
  const vehicles = useVehicleList()
  const selected = useSelectedKey()
  const [others] = useSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
  const [own] = useSetting('custom_aircraft_icon_image', '')
  const arrows = useLook((s) => s.map.vehicle) === 'arrow'
  const flat = useFlatVehicles()

  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const arrow = new Path2D(ARROW)
    const poses = posesOf(map), eases = poses.use()
    let frame = 0, last = '', tokens: object | undefined
    /** Where it is and points, eased as its model would be, or as it last said before the first of that. */
    const place = (v: VehicleInfo) => {
      const f = fastRef(v.key).current
      if (!f || (f.lat === 0 && f.lng === 0)) return undefined
      const eased = poses.get(v.key)
      return eased ?? { lat: f.lat, lng: f.lng, alt: baseOf(v.key) + f.alt, yaw: f.yaw }
    }
    const draw = (v: VehicleInfo) => {
      const at = place(v), on = v.key === selected
      const p = at && project3(map, at)
      if (!at || !p || (!on && others === 'Hidden')) return
      ctx.save()
      ctx.translate(p.x, p.y)
      if (!on && others !== 'Normal') ctx.globalAlpha = 0.5
      if (flat) {
        const marker = own && picture(own).naturalWidth ? customMarker(own) : vehicleMarker(v)
        // its nose as the screen has it: the ground's directions are not the screen's on a tilted map
        const ahead = project3(map, { lat: at.lat + (Math.cos(at.yaw * rad) * 30) / 111_320, lng: at.lng + (Math.sin(at.yaw * rad) * 30) / (111_320 * Math.cos(at.lat * rad)), alt: at.alt })
        ctx.save()
        if (!marker.upright && ahead) ctx.rotate(Math.atan2(ahead.x - p.x, p.y - ahead.y))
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
      }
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
    const paint = () => {
      const { clientWidth: w, clientHeight: h } = el
      const c = map.getCenter()
      const now = [loaded, w, h, c.lng, c.lat, map.getZoom(), map.getBearing(), map.getPitch(), map.getRoll(), map.getVerticalFieldOfView(), window.devicePixelRatio, ...vehicles.map((v) => {
        const at = place(v)
        return at && `${at.lat},${at.lng},${at.alt.toFixed(1)},${at.yaw.toFixed(1)}`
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
      if (!flat && vehicles.length < 2) return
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
    // with the map as it is drawn, so that a drag does not leave them a frame behind it
    map.on('render', paint)
    return () => {
      eases()
      cancelAnimationFrame(frame)
      map.off('render', paint)
    }
  }, [map, vehicles, selected, others, own, arrows, flat])
  return <canvas ref={canvas} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}
