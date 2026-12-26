import type { ComponentType } from 'react'
import { inBrowser } from '../stores/browser.ts'
import { desktop } from '../stores/clients.ts'

/** The Tools window's groups, in its order. */
export const toolGroups = ['Vehicle', 'Firmware & Hardware', 'Logs', 'Maps & Terrain', 'Outputs & Links', 'Swarm', 'Video', 'Planner', 'Developer'] as const
export type ToolGroup = (typeof toolGroups)[number]

/**
 * A window of the app that is not modal: an EKF status, a mirror, a log browser. Any file named `*.windows.ts` that exports
 * `windows: AppWindow[]` is found by itself; its View should be lazy.
 */
export interface AppWindow {
  id: string
  title: string
  View: ComponentType
  width?: number | string
  /**
   * The size of its own window. With one it opens there in the desktop app and is never in the page, as TP's are all windows
   * of their own: in the page it lies under the websites HELP and SETUP show, which Electron draws over the page. In a
   * browser it opens in the page, with a button that moves it out. Without one it is in the page everywhere.
   */
  popOut?: { width: number; height: number }
  /** where the Tools window lists it, and what it says about it there */
  tool?: {
    group: ToolGroup
    text: string
    /** what its button there says; "Open" when left out */
    press?: string
    danger?: boolean
  }
  /** other words Search everything finds it by */
  keywords?: string
  /** it needs the network or the programs of this computer, which a browser doesn't give (stores/browser.ts) */
  desktopOnly?: boolean
  /** it has nothing to show without one */
  needsVehicle?: boolean
  /** a tool that only does something, with no window: it is run instead of opened */
  run?: () => void | Promise<void>
}
const found = import.meta.glob<{ windows: AppWindow[] }>('../**/*.windows.ts', { eager: true })
export const appWindows: readonly AppWindow[] = Object.values(found).flatMap((m) => m.windows).filter((w) => !(inBrowser && w.desktopOnly))

/** This page is one of the app's windows of its own (`?view=`), and not the app's main window. */
export const inOwnWindow = typeof location !== 'undefined' && new URLSearchParams(location.search).has('view')

export const popOutWindow = (w: AppWindow): void => {
  if (w.popOut) desktop.call('window.popOut', { view: `window:${w.id}`, title: w.title, ...w.popOut }).catch(console.error)
}
