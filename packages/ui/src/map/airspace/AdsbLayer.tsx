import { useEffect, useMemo, useRef, useState } from 'react'
import { predict } from '@tpn/core/outputs/adsb/index.ts'
import { fastRef, readField, readUnits, useField, useSelectedKey, useSetting } from '../../stores/index.ts'
import { circlePoints, collection, GeoLayer, lineFeature, MapMarker } from '../layers.tsx'
import { useMap, type LngLat } from '../MapView.tsx'
import { planeColor, planeText, sprite, useTraffic } from './traffic.ts'

const SIZE = 72, RAD = Math.PI / 180
const files = import.meta.glob<string>('./sprites/*.png', { eager: true, query: '?url', import: 'default' })
const pictures = new Map<string, HTMLImageElement>()
const colored = new Map<string, HTMLCanvasElement>()

/** A sprite with its white parts in a color; undefined until it has loaded. TP GMapMarkerADSBPlane.ColorSprite. */
function picture(name: string, color: string): HTMLCanvasElement | undefined {
  const key = `${name} ${color}`
  const done = colored.get(key)
  if (done) return done
  let image = pictures.get(name)
  if (!image) {
    image = new Image()
    image.src = files[`./sprites/${name}.png`]!
    pictures.set(name, image)
  }
  if (!image.complete || !image.naturalWidth) return undefined
  const layer = (draw: (c: CanvasRenderingContext2D) => void) => {
    const el = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
    draw(el.getContext('2d', { willReadFrequently: true })!)
    return el
  }
  const fill = layer((c) => {
    c.fillStyle = color
    c.fillRect(0, 0, SIZE, SIZE)
  }).getContext('2d')!.getImageData(0, 0, 1, 1).data
  const el = layer((c) => {
    c.drawImage(image, 0, 0, SIZE, SIZE)
    const data = c.getImageData(0, 0, SIZE, SIZE)
    for (let i = 0; i < data.data.length; i += 4) if (data.data[i + 3] && data.data[i] === 255 && data.data[i + 1] === 255 && data.data[i + 2] === 255) data.data.set(fill, i)
    c.putImageData(data, 0, 0)
  })
  colored.set(key, el)
  return el
}

/** The aircraft around, carried along between two updates; what the vehicle's obstacle avoidance sees, as circles; and rings around the vehicle. */
export function AdsbLayer() {
  const map = useMap()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tip, setTip] = useState<string>()
  // a press keeps a plane's tooltip open, as TP's DisplayICAO does
  const [kept, setKept] = useState<readonly string[]>([])
  const any = useTraffic((s) => s.planes.length > 0)
  const on = useSetting('enableadsb', false)[0]

  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext('2d')!
    let frame = 0, drawn = false
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const { planes } = useTraffic.getState()
      if (!planes.length && !drawn) return
      const { clientWidth: w, clientHeight: h } = el, dpr = window.devicePixelRatio
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) Object.assign(el, { width: Math.round(w * dpr), height: Math.round(h * dpr) })
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      drawn = planes.length > 0
      const now = Date.now()
      for (const p of planes) {
        const at = predict(p, now), { x, y } = map.project([at.lng, at.lat])
        if (x < -60 || y < -60 || x > w + 60 || y > h + 60) continue
        if (p.obstacle !== undefined) {
          ctx.strokeStyle = '#FF0000'
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.arc(x, y, Math.max(2, (p.obstacle * 512 * 2 ** map.getZoom()) / (40075016.686 * Math.cos(at.lat * RAD))), 0, 2 * Math.PI)
          ctx.stroke()
          continue
        }
        const { name, scale } = sprite(p.category)
        const image = picture(name, planeColor(p))
        if (!image) continue
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate((p.heading - map.getBearing()) * RAD)
        ctx.drawImage(image, (-SIZE * scale) / 2, (-SIZE * scale) / 2, SIZE * scale, SIZE * scale)
        ctx.restore()
      }
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [map])

  useEffect(() => {
    if (!any) return
    const at = (e: { point: { x: number; y: number } }) => {
      const now = Date.now()
      return useTraffic.getState().planes.filter((p) => p.obstacle === undefined).map((p) => {
        const to = predict(p, now), q = map.project([to.lng, to.lat])
        return { id: p.id, away: Math.hypot(q.x - e.point.x, q.y - e.point.y) }
      }).filter((p) => p.away < 18).sort((a, b) => a.away - b.away)[0]?.id
    }
    const move = (e: { point: { x: number; y: number } }) => { setTip(at(e)) }
    const leave = () => { setTip(undefined) }
    const click = (e: { point: { x: number; y: number } }) => {
      const id = at(e)
      if (id) setKept((k) => (k.includes(id) ? k.filter((i) => i !== id) : [...k, id]))
    }
    map.on('mousemove', move)
    map.on('mouseout', leave)
    map.on('click', click)
    return () => {
      map.off('mousemove', move)
      map.off('mouseout', leave)
      map.off('click', click)
    }
  }, [map, any])

  return (
    <>
      {on && <Rings />}
      <canvas ref={canvas} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
      {[...new Set([...kept, ...(tip ? [tip] : [])])].map((id) => <PlaneTip key={id} id={id} />)}
    </>
  )
}

function PlaneTip({ id }: { id: string }) {
  const plane = useTraffic((s) => s.planes.find((p) => p.id === id))
  const vehicle = useSelectedKey()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()) }, 100)
    return () => { clearInterval(timer) }
  }, [])
  if (!plane) return null
  const fast = vehicle === undefined ? undefined : fastRef(vehicle).current
  const own = fast && { lat: fast.lat, lng: fast.lng, altasl: readField('altasl', vehicle) ?? 0 }
  return <Tip at={predict(plane, now)} text={planeText(plane, readUnits(), now, own)} />
}
export function Tip({ at, text }: { at: LngLat; text: string }) {
  const map = useMap()
  // on its other side near the right edge, where it would be cut off
  const left = map.project(at).x > map.getContainer().clientWidth / 2
  return <MapMarker key={String(left)} at={at} anchor={left ? 'right' : 'left'} z={5}><div className="pill ghost s12" role="tooltip" style={{ [left ? 'marginRight' : 'marginLeft']: 26, height: 'auto', padding: '5px 10px', whiteSpace: 'pre-line', pointerEvents: 'none' }}>{text}</div></MapMarker>
}

const RINGS = [1000, 5000, 10_000]
const ringLayers = [
  { id: 'adsb-rings-case', type: 'line' as const, paint: { 'line-color': '#000', 'line-opacity': 0.35, 'line-width': 3 } },
  { id: 'adsb-rings', type: 'line' as const, paint: { 'line-color': '#FFA500', 'line-opacity': 0.8, 'line-width': 1.25, 'line-dasharray': [4, 3] } },
]
/** 1, 5 and 10 km around the vehicle: where a plane is spoken of, close, and very close. */
function Rings() {
  // to some 10 m, as they are large
  const lat = Number(useField('lat', 0).toFixed(4)), lng = Number(useField('lng', 0).toFixed(4))
  const known = lat !== 0 || lng !== 0
  const rings = useMemo(() => (known ? RINGS.map((r) => ({ r, points: circlePoints({ lat, lng }, r) })) : []), [known, lat, lng])
  const data = useMemo(() => collection(rings.map(({ points }) => lineFeature([...points, points[0]!]))), [rings])
  return (
    <>
      <GeoLayer id="adsb-rings" data={data} layers={ringLayers} />
      {rings.map(({ r }) => <MapMarker key={r} at={{ lat: lat + r / 111_319.5, lng }} z={1}><div className="s11" style={{ color: '#FFA500', textShadow: '0 0 3px #000, 0 0 3px #000', pointerEvents: 'none' }}>{r / 1000} km</div></MapMarker>)}
    </>
  )
}
