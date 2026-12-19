import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

export const pages: Page[] = [{
  id: 'geofence', title: 'GeoFence', order: 10, display: 'displayGeoFence', shown: (c) => c.connected && c.firmware === 'ArduCopter2', keywords: 'fence altitude radius FENCE_ENABLE FENCE_TYPE FENCE_ACTION',
  View: lazy(() => import('./Fence.tsx')),
}]
