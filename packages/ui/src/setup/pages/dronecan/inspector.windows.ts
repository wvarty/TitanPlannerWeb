import { lazy } from '../../../components/lazy.ts'
import type { AppWindow } from '../../../windows/registry.ts'

export const windows: AppWindow[] = [
  { id: 'dronecan-inspector', title: 'DroneCAN Inspector', View: lazy(() => import('./Inspector.tsx')), width: 900, popOut: { width: 900, height: 640 }, keywords: 'uavcan messages bus can' },
]
