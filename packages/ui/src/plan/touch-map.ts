import { useEffect, useState } from 'react'
import type { LngLat } from '../map/index.ts'
import { usePlanScreen } from './context.ts'

/** The middle of PLAN's map, as it is moved. */
export function useMiddle(): LngLat | undefined {
  const map = usePlanScreen((s) => s.map)
  const [at, setAt] = useState<LngLat>()
  useEffect(() => {
    if (!map) return
    const move = () => { const c = map.getCenter(); setAt({ lat: c.lat, lng: c.lng }) }
    move()
    map.on('move', move)
    return () => { map.off('move', move) }
  }, [map])
  return at
}
