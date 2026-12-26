import { useEffect, useRef } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { useMapMode } from './camera.ts'
import { useMap } from './MapView.tsx'

/** the ring's inner radius across its widest, in pixels, and how far from the pointer the ground found under it may be */
const RADIUS = 13, NEAR = 12
const RAD = Math.PI / 180, AROUND = 40075016.686

/**
 * Where on the ground the mouse is, while the map is seen at an angle: there the pointer alone does not say how far off the
 * place under it is. Not from straight above, where it does. Ours: TP's maps have none. It comes and goes by fading.
 *
 * A ring that lies on the ground, with a dot in it. It is drawn at the pointer itself, in the shape a ring on the ground there
 * has on the screen, with every frame the map draws: as a place on the map it came a few frames after the camera, which a
 * camera that goes with a vehicle left behind, so that it shook under a mouse that was still. It is as wide on the screen
 * wherever it lies, by the maintainer: as a ring of one size on the ground it was large near the camera and small far off.
 */
export function PointerMark() {
  const map = useMap()
  const [mode] = useMapMode()
  const mark = useRef<HTMLElement>(null)
  const tilted = mode !== '2d'
  useEffect(() => {
    const el = mark.current
    if (!tilted || !el) return
    let point: { x: number; y: number } | undefined, frame = 0
    /** Puts it under the pointer; false where there is no ground there, or no pointer. */
    const put = (): boolean => {
      if (!point) return false
      const ground = map.unproject([point.x, point.y]), at = map.project(ground)
      // over the sky there is no ground under it: the place given then is elsewhere on the screen
      if (!(Math.hypot(at.x - point.x, at.y - point.y) < NEAR)) return false
      // a step east and one north on the ground, of some pixels where the map's middle is
      const meters = (RADIUS * AROUND * Math.cos(ground.lat * RAD)) / (512 * 2 ** map.getZoom())
      const east = map.project([ground.lng + meters / (111_320 * Math.cos(ground.lat * RAD)), ground.lat]), north = map.project([ground.lng, ground.lat + meters / 111_320])
      // how the ground there lies on the screen, its tilt and its turn: a circle on it is an ellipse, which is made as wide
      // as the ring is, whatever its distance
      const [a, b, c, d] = [east.x - at.x, east.y - at.y, at.x - north.x, at.y - north.y] as [number, number, number, number]
      const sum = a * a + b * b + c * c + d * d, det = a * d - b * c, widest = Math.sqrt((sum + Math.sqrt(Math.max(0, sum * sum - 4 * det * det))) / 2)
      const shape = [a, b, c, d].map((v) => v / widest)
      if (!(widest > 0) || !shape.every(Number.isFinite)) return false
      el.style.transform = `translate(${point.x}px,${point.y}px) matrix(${shape.join(',')},0,0)`
      return true
    }
    const place = () => {
      frame = 0
      // one that goes keeps its place and shape, and fades out there
      if (put()) el.dataset['on'] = ''
      else delete el.dataset['on']
    }
    const later = () => { frame ||= requestAnimationFrame(place) }
    // not while a button is held: the map is being dragged or turned, and the mark would stay where the mouse was
    const move = (e: MapMouseEvent) => {
      point = e.originalEvent.buttons ? undefined : e.point
      later()
    }
    const out = () => {
      point = undefined
      later()
    }
    map.on('mousemove', move)
    map.on('mousedown', out)
    map.on('mouseout', out)
    // with the frame the map has just drawn, as the map moves under a mouse that is still
    map.on('render', place)
    return () => {
      map.off('mousemove', move)
      map.off('mousedown', out)
      map.off('mouseout', out)
      map.off('render', place)
      cancelAnimationFrame(frame)
      delete el.dataset['on']
    }
  }, [map, tilted])
  return <i className="aim" data-part="pointer-mark" ref={mark} aria-hidden />
}
