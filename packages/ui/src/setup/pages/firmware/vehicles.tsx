/** The vehicles ArduPilot has a firmware for, as TP's tiles; drawn as in the mock. */
import type { ReactNode } from 'react'

const dim = 'var(--t3)'
const quad = [[46.1, 17.9], [46.1, 46.1], [17.9, 46.1], [17.9, 17.9]] as const
export interface VehicleKind { /** the manifest's mav-type */ type: string; title: string; text: string; icon: ReactNode }
export const vehicleKinds: readonly VehicleKind[] = [
  { type: 'FIXED_WING', title: 'Plane', text: 'Fixed wing and VTOL', icon: <path d="M32 8c2 0 3 3 3 6v8l20 11v5l-20-6v10l6 5v4l-9-3-9 3v-4l6-5V32L9 38v-5l20-11v-8c0-3 1-6 3-6z" /> },
  { type: 'Copter', title: 'Copter', text: 'Tri, quad, Y6, hexa, octa', icon: <>{quad.map(([x, y]) => <g key={`${x}${y}`}><line x1="32" y1="32" x2={x} y2={y} stroke={dim} strokeWidth="3" /><circle cx={x} cy={y} r="8" fill="none" stroke="currentColor" strokeWidth="3" /></g>)}<rect x="27" y="27" width="10" height="10" rx="2" /></> },
  { type: 'HELICOPTER', title: 'Helicopter', text: 'Traditional', icon: <><ellipse cx="28" cy="36" rx="14" ry="9" /><path d="M40 34h18v4H40z" /><path d="M6 22h46" stroke={dim} strokeWidth="3" strokeLinecap="round" /><path d="M28 22v6M56 30v12" stroke="currentColor" strokeWidth="3" /></> },
  { type: 'GROUND_ROVER', title: 'Rover', text: 'Cars and boats', icon: <><rect x="18" y="14" width="28" height="36" rx="6" /><g fill={dim}><rect x="10" y="16" width="6" height="12" rx="2" /><rect x="48" y="16" width="6" height="12" rx="2" /><rect x="10" y="36" width="6" height="12" rx="2" /><rect x="48" y="36" width="6" height="12" rx="2" /></g></> },
  { type: 'SUBMARINE', title: 'Sub', text: 'Underwater vehicles', icon: <><rect x="10" y="24" width="44" height="18" rx="9" /><rect x="26" y="14" width="10" height="10" rx="2" /><path d="M54 33l8-7v14z" fill={dim} /></> },
  { type: 'ANTENNA_TRACKER', title: 'Antenna Tracker', text: 'Points at the vehicle', icon: <><path d="M14 26a18 18 0 0 1 36 0z" /><path d="M32 26v24M22 52h20" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /><path d="M32 26l10-14" stroke={dim} strokeWidth="3" /></> },
]
