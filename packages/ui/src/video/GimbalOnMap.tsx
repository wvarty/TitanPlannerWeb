import './gimbal.css'
import { Suspense, type ReactNode } from 'react'
import { lazy } from '../components/lazy.ts'
import type { MenuEntry } from '../components/index.ts'
import { MapMarker } from '../map/index.ts'
import { placeGimbal, popOutGimbal, useGimbal } from './gimbal.ts'

const GimbalVideo = lazy(() => import('./GimbalVideo.tsx'))
/** FLY's map with the gimbal's video over it or in its corner. */
export function GimbalStage({ children }: { children: ReactNode }) {
  const { place, miniMap } = useGimbal()
  return (
    <div className={`mapstage ${place}${place === 'full' && !miniMap ? ' nomap' : ''}`}>
      <div className="mapbox">{children}</div>
      {place !== 'off' && <div className="gvbox"><Suspense><GimbalVideo onMap /></Suspense></div>}
    </div>
  )
}
/** The ground under the mouse in the gimbal's picture. */
export function GimbalPointer() {
  const at = useGimbal((s) => s.pointer)
  return at && <MapMarker at={{ lat: at.lat, lng: at.lng }}><div className="gdot" role="img" aria-label="Where the mouse points in the gimbal’s video" /></MapMarker>
}
export const gimbalMenu = (): MenuEntry[] => [
  { label: 'Video Full Sized', onSelect: () => { placeGimbal('full') } },
  { label: 'Video Mini', onSelect: () => { placeGimbal('mini') } },
  { label: 'Video Pop Out', onSelect: popOutGimbal },
]
