import type { ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import { flyTabs } from '../fly/tabs.tsx'
import { appWindows } from '../windows/registry.ts'

/** What can be the whole of a window: `desktop.call('window.popOut', { view: 'hud', ... })` opens `?view=hud`. Add a pop-out here. */
export const views: Record<string, ComponentType> = {
  gallery: lazy(() => import('../gallery/index.tsx')),
  hud: lazy(async () => ({ default: (await import('../fly/hud/HudPane.tsx')).HudPopOut })),
  map: lazy(async () => ({ default: (await import('../fly/map/FlyMap.tsx')).FlyMap })),
}
for (const tab of flyTabs) views[`fly:${tab.id}`] = tab.View
/** A window of the app in a window of its own: windows/registry.ts. */
for (const w of appWindows) views[`window:${w.id}`] = w.View
