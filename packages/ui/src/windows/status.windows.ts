import { createElement, lazy, type ComponentType } from 'react'
import type { AppWindow } from './registry.ts'

/** Loaded when it is first shown. A plain component around it, as a pop-out wraps its view in lazy() again, which React does not take. */
const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}

export const windows: AppWindow[] = [
  {
    id: 'ekf', title: 'EKF Status', width: 366, popOut: { width: 380, height: 640 }, needsVehicle: true, keywords: 'estimator variance velocity compass terrain flags',
    View: later(() => import('./ekf.tsx')), tool: { group: 'Vehicle', text: 'How far the estimator trusts its sensors, and what it can tell' },
  },
  {
    id: 'vibration', title: 'Vibration', width: 330, popOut: { width: 340, height: 420 }, needsVehicle: true, keywords: 'vibe clipping accelerometer',
    View: later(() => import('./vibration.tsx')), tool: { group: 'Vehicle', text: 'Vibration on each axis, and accelerometer clipping' },
  },
  {
    id: 'prearm', title: 'Prearm Checks', width: 420, needsVehicle: true, keywords: 'arming ready to arm failing',
    View: later(() => import('./prearm.tsx')), tool: { group: 'Vehicle', text: 'Why the vehicle will not arm' },
  },
  {
    id: 'linkstats', title: 'Link Stats', width: 560, popOut: { width: 580, height: 560 }, keywords: 'connection statistics bytes packets lost quality mavlink signing',
    View: later(() => import('./linkstats.tsx')), tool: { group: 'Outputs & Links', text: 'What goes over the connection, and what is lost' },
  },
  {
    id: 'inspector', title: 'MAVLink Inspector', width: 620, popOut: { width: 620, height: 620 }, keywords: 'messages fields rates bandwidth graph',
    View: later(() => import('./inspector.tsx')), tool: { group: 'Developer', text: 'Every message with its rate and fields, and a graph of any of them' },
  },
]
