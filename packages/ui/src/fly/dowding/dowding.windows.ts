import { createElement } from 'react'
import { lazy } from '../../components/lazy.ts'
import type { AppWindow } from '../../windows/registry.ts'

const View = lazy(() => import('./Dowding.tsx'))
export const windows: AppWindow[] = [
  { id: 'dowding', title: 'Dowding', desktopOnly: true, width: 560, popOut: { width: 580, height: 760 }, keywords: 'counter drone contacts antenna tracker cot plugin', View: () => createElement(View), tool: { group: 'Outputs & Links', text: 'Drones Dowding sees, and an antenna tracker that follows one' } },
]
