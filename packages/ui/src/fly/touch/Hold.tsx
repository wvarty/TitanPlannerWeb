import { useEffect, useRef } from 'react'
import { buzz } from '../../components/Slide.tsx'
import { useMap, type LngLat } from '../../map/MapView.tsx'

/** Held this long the map has its commands; a finger that moved this far first is dragging it. spec/docs/13-mobile.md */
const HELD = 450, MOVED = 12

/** Press and hold on the map, in place of the right-click. */
export function Hold({ onHold, skip = '.poi, .tgo' }: { onHold(at: LngLat, x: number, y: number): void; /** what has a press of its own */ skip?: string }) {
  const map = useMap()
  const call = useRef(onHold)
  useEffect(() => { call.current = onHold })
  useEffect(() => {
    const box = map.getCanvasContainer()
    let timer: ReturnType<typeof setTimeout> | undefined
    let from: { id: number; x: number; y: number } | undefined
    const stop = () => { clearTimeout(timer); from = undefined }
    const down = (e: PointerEvent) => {
      // a second finger zooms
      if (from || !e.isPrimary || e.button !== 0) return stop()
      // what can be dragged itself is not the map
      if ((e.target as Element).closest(skip)) return
      from = { id: e.pointerId, x: e.clientX, y: e.clientY }
      timer = setTimeout(() => {
        if (!from) return
        const { x, y } = from, r = box.getBoundingClientRect(), at = map.unproject([from.x - r.left, from.y - r.top])
        from = undefined
        buzz()
        call.current({ lat: at.lat, lng: at.lng }, x, y)
      }, HELD)
    }
    const move = (e: PointerEvent) => { if (from?.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) >= MOVED) stop() }
    box.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      stop()
      box.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [map, skip])
  return null
}
