import { createElement } from 'react'
import { lazy } from '../../components/lazy.ts'
import type { AppWindow } from '../registry.ts'

const View = lazy(() => import('./Geotag.tsx'))
export const windows: AppWindow[] = [{
  id: 'geotag', title: 'Geotag Photos', width: 'min(1180px, calc(100vw - 184px))', popOut: { width: 1220, height: 780 }, keywords: 'georef images pictures exif camera cam trig log survey', View: () => createElement(View),
  tool: { group: 'Logs', text: 'Puts where each was taken into the photos of a flight, from its log' },
}]
