import { createElement } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const View = lazy(() => import('./Map3DView.tsx'))
const Map3DWindow = () => createElement('div', { style: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 'min(62vh, 560px)' } }, createElement(View))

export const windows: AppWindow[] = [
  {
    id: 'map3d', title: '3D Map Window', width: 860, popOut: { width: 960, height: 640 }, keywords: '3d terrain map chase fpv first person view', View: Map3DWindow,
    tool: { group: 'Maps & Terrain', text: 'The terrain, the mission and the vehicles in 3D, in a window of its own' },
  },
]
