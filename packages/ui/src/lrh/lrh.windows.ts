import { createElement } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const View = lazy(() => import('./Lrh.tsx'))
export const windows: AppWindow[] = [{
  id: 'lrh', title: 'LRH Dashboard', width: 'min(1420px, calc(100vw - 48px))', popOut: { width: 1280, height: 800 }, keywords: 'long range hooligans pps bingo efficiency battery ctrl l', View: () => createElement(View),
  tool: { group: 'Vehicle', text: 'Power, range and link over 60 s' },
}]
