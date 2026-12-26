import { useEffect, useState } from 'react'
import { bearing, distance } from '@tgcs/core/state/geo.ts'
import { Button, Icon } from '../../components/index.ts'
import type { LngLat } from '../../map/index.ts'
import { useUnits } from '../../stores/index.ts'

interface Here { at: LngLat | undefined; /** where the top of the screen points, in degrees from north */ heading: number | undefined; error: string | undefined }
/** This device's own position and compass, once a person has asked for them. */
function useHere(on: boolean): Here {
  const [here, set] = useState<Here>({ at: undefined, heading: undefined, error: undefined })
  useEffect(() => {
    if (!on) return
    const location = navigator.geolocation as Geolocation | undefined
    if (!location) return set((h) => ({ ...h, error: 'This device has no position.' }))
    const id = location.watchPosition(
      ({ coords }) => set((h) => ({ ...h, at: { lat: coords.latitude, lng: coords.longitude }, error: undefined })),
      (e) => set((h) => ({ ...h, error: e.code === e.PERMISSION_DENIED ? 'The position is not allowed for this app.' : 'This device doesn’t know where it is yet.' })),
      { enableHighAccuracy: true, maximumAge: 5000 },
    )
    // only the absolute one is turned to north
    const turned = (e: Event) => {
      const { alpha } = e as DeviceOrientationEvent
      if (alpha !== null) set((h) => ({ ...h, heading: (360 - alpha + screen.orientation.angle + 360) % 360 }))
    }
    addEventListener('deviceorientationabsolute', turned)
    return () => {
      location.clearWatch(id)
      removeEventListener('deviceorientationabsolute', turned)
    }
  }, [on])
  return here
}

/** Which way to turn to face where the aircraft was last heard. */
export function Direction({ to }: { to: LngLat }) {
  const [on, setOn] = useState(false), { at, heading, error } = useHere(on), { dist } = useUnits()
  if (!on) return <Button size="large" onClick={() => setOn(true)}><Icon name="compass" size={20} />Show the Direction</Button>
  if (!at) return <span className="t2" role="status">{error ?? 'Finding this device’s position…'}</span>
  const a = { ...at, alt: 0 }, b = { ...to, alt: 0 }, way = (bearing(a, b) + 360) % 360, far = `${(distance(a, b) * dist.multiplier).toFixed(0)} ${dist.name} from you`
  const turn = heading === undefined ? undefined : ((way - heading + 540) % 360) - 180
  return (
    <div className="fx g12 tdir" role="status">
      <svg viewBox="-24 -24 48 48" width={64} aria-hidden><g transform={`rotate(${turn ?? way})`}><path d="M0 -20L13 14L0 7L-13 14Z" fill="currentColor" /></g></svg>
      <span className="col"><span className="h2">{turn === undefined ? `Bearing ${Math.round(way) % 360}°` : Math.abs(turn) < 8 ? 'Straight ahead' : `Turn ${turn > 0 ? 'right' : 'left'} ${Math.round(Math.abs(turn))}°`}</span><span className="t2">{far}{turn === undefined && ', no compass here'}</span></span>
    </div>
  )
}
