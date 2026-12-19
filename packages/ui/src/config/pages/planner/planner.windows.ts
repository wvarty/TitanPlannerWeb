import { createElement, type ComponentType } from 'react'
import { lazy } from '../../../components/lazy.ts'
import type { AppWindow } from '../../../windows/registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
export const windows: AppWindow[] = [
  { id: 'all-settings', title: 'All Settings', width: 620, keywords: 'advanced config keys values ConfigPlannerAdv', View: later(() => import('./AllSettings.tsx')), tool: { group: 'Planner', text: 'Every setting the planner keeps, by its name' } },
  { id: 'layout', title: 'Custom Layout', width: 560, keywords: 'display basic advanced hide show tabs pages', View: later(() => import('./LayoutEditor.tsx')), tool: { group: 'Planner', text: 'Which pages, tabs and tools are shown' } },
]
