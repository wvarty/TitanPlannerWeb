import { createElement } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const View = lazy(() => import('./Tools.tsx'))
export const windows: AppWindow[] = [{ id: 'tools', title: 'Tools', width: 'min(1250px, calc(100vw - 48px))', View: () => createElement(View), keywords: 'ctrl f utilities' }]
