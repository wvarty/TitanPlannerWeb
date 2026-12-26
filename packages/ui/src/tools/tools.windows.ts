import { createElement } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const View = lazy(() => import('./Tools.tsx'))
// A window of its own, as TP's is (temp.cs), by the maintainer: in the page it lay under the websites that HELP and SETUP show,
// which Electron draws over the page
export const windows: AppWindow[] = [{ id: 'tools', title: 'Tools', width: 'min(1250px, calc(100vw - 48px))', popOut: { width: 1250, height: 800 }, View: () => createElement(View), keywords: 'ctrl f utilities' }]
