import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP InitialSetup.cs: in Optional Hardware, connected or not. */
export const pages: Page[] = [
  { id: 'dronecan', title: 'DroneCAN/UAVCAN', section: 'Optional Hardware', order: 308, needs: 'none', View: lazy(() => import('./DroneCan.tsx')), keywords: 'can bus node slcan periph uavcan here3 here4 esc firmware' },
]
