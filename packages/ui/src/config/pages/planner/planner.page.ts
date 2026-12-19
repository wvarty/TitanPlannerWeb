import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

export const pages: Page[] = [{
  id: 'planner', title: 'TitanPlanner', order: 900, needs: 'none', display: 'displayPlannerSettings',
  keywords: 'settings preferences units theme language layout profile telemetry rates speech voice severity GCS ID password log folder keyboard shortcuts updates planner',
  View: lazy(() => import('./Planner.tsx')),
}]
