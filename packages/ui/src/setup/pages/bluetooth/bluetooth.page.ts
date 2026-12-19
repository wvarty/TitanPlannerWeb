import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

export const pages: Page[] = [
  { id: 'bluetooth', title: 'Bluetooth Setup', section: 'Optional Hardware', order: 340, needs: 'none', View: lazy(() => import('./Bluetooth.tsx')), keywords: 'hc-05 hc-06 module pin baud' },
]
