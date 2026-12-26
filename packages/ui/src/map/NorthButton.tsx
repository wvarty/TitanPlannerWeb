import { useEffect, useState, type CSSProperties } from 'react'
import { Disc } from '../components/index.ts'
import { faceNorth, useMapMode } from './camera.ts'
import { useMap } from './MapView.tsx'

/**
 * A compass whose needle points north as the map is turned; a press turns the map north up again, at the tilt it has. Not
 * while the camera goes with a vehicle, which turns it.
 */
export function NorthButton() {
  const map = useMap()
  const [mode] = useMapMode()
  const [bearing, setBearing] = useState(() => map.getBearing())
  useEffect(() => {
    const turn = () => { setBearing(map.getBearing()) }
    map.on('rotate', turn)
    return () => { map.off('rotate', turn) }
  }, [map])
  // the icon's needle points up and to the right as it is drawn
  return <Disc icon="compass" label="North up" className="north" style={{ '--turn': `${-bearing - 45}deg` } as CSSProperties} disabled={mode === 'chase' || mode === 'fpv'} onClick={() => faceNorth(map)} />
}
