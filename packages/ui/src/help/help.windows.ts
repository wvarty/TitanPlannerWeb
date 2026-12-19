import { createElement, type ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
export const windows: AppWindow[] = [
  { id: 'console', title: 'Console', width: 760, popOut: { width: 820, height: 560 }, keywords: 'debug log errors output', View: later(() => import('./Console.tsx')), tool: { group: 'Developer', text: 'What the planner writes about itself as it runs' } },
  { id: 'licenses', title: 'Open Source Licenses', width: 760, keywords: 'licenses third party packages', View: later(() => import('./Licenses.tsx')) },
]
