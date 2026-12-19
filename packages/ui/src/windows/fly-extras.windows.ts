import { lazy } from '../components/lazy.ts'
import type { AppWindow } from './registry.ts'

export const windows: AppWindow[] = [
  {
    id: 'multiplot', title: 'Multi Plot', width: 1250, popOut: { width: 1250, height: 780 }, keywords: 'graph plot live data status mavlink fields',
    View: lazy(() => import('./multiplot/index.tsx')), tool: { group: 'Vehicle', text: 'A window of graphs of Status values and MAVLink fields' },
  },
  {
    id: 'checklist', title: 'Preflight Checklist', width: 1100, popOut: { width: 1100, height: 640 }, keywords: 'checks before flight editor preflight',
    View: lazy(() => import('./checklist/index.tsx')), tool: { group: 'Planner', text: 'The checks of the PreFlight tab' },
  },
  {
    id: 'warnings', title: 'Warning Manager', width: 960, popOut: { width: 960, height: 520 }, keywords: 'alerts speech custom warning coloring',
    View: lazy(() => import('./warnings/index.tsx')), tool: { group: 'Planner', text: 'Say something, or color a reading, when it passes a limit' },
  },
]
