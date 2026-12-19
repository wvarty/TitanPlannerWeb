import { createElement } from 'react'
import { lazy } from '../../components/lazy.ts'
import type { AppWindow } from '../../windows/registry.ts'

const View = lazy(() => import('./StackedOrbit.tsx'))
export const windows: AppWindow[] = [{
  id: 'stackedorbit', title: 'Stacked Orbit', width: 720, keywords: 'swarm planes circle altitude separation loiter', View: () => createElement(View),
  tool: { group: 'Swarm', text: 'Several planes circling one point, one above the other' },
}]
