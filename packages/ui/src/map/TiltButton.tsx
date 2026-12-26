import { Disc } from '../components/index.ts'
import { useMapMode } from './camera.ts'

/** Swaps the map between 2D, seen from above, and 3D. The middle button of the mouse tilts it too. */
export function TiltButton() {
  const [mode, setMode] = useMapMode()
  const tilted = mode !== '2d'
  return <Disc icon="cube" label="3D" pressed={tilted} className={tilted ? 'on' : ''} onClick={() => setMode(tilted ? '2d' : '3d')} />
}
