/** The websites TP shows in SETUP's Web Tools, in a view of their own over the page: nothing of the app is reachable from them. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

/** This app's own pages on GitHub. */
export const repository = 'https://github.com/Titan-Dynamics/TitanGCS'
/**
 * The only sites that are shown. TP ConfigAM32.cs, ConfigTitanLRS.cs, ConfigLRSBackpack.cs, ConfigEdgeTXBuddy.cs. Each gets its own storage, and may ask for a device of the
 * kinds named here, which the person then picks. The `guide-` ones are what HELP shows beside its list of guides, by the maintainer: they are given no device.
 */
export const webTools = {
  am32: { url: 'https://am32.ca/configurator', devices: ['serial'] },
  titanlrs: { url: 'https://titan-dynamics.github.io/TitanLRS-Web-Flasher/', devices: ['serial', 'usb'] },
  backpack: { url: 'http://10.0.0.1/', devices: [] },
  edgetx: { url: 'https://buddy.edgetx.org/#/flash', devices: ['usb', 'hid'] },
  'guide-ardupilot': { url: 'https://ardupilot.org/ardupilot/', devices: [] },
  'guide-plane': { url: 'https://ardupilot.org/plane/', devices: [] },
  'guide-copter': { url: 'https://ardupilot.org/copter/', devices: [] },
  'guide-rover': { url: 'https://ardupilot.org/rover/', devices: [] },
  'guide-titangcs': { url: `${repository}/blob/HEAD/README.md`, devices: [] },
  'guide-titanlrs': { url: 'https://github.com/Titan-Dynamics/TitanLRS', devices: [] },
} as const satisfies Record<string, { url: string; devices: readonly ('serial' | 'usb' | 'hid')[] }>
export type WebTool = keyof typeof webTools
/** One of HELP's guides. */
export const isGuide = (tool: WebTool): boolean => tool.startsWith('guide-')

const tool = z.enum(Object.keys(webTools) as [WebTool, ...WebTool[]])
/** in CSS pixels of the page */
const bounds = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
export interface WebDevice { id: string; name: string }
export const webviewMethods = {
  /** Shows the site there. One that was shown before is as it was left. */
  'webview.show': method(z.object({ tool, bounds })).returns<void>(),
  'webview.hide': method(z.object({ tool })).returns<void>(),
  'webview.reload': method(z.object({ tool })).returns<void>(),
  /** Answers `webviewDevices`: the one picked, or null. */
  'webview.choose': method(z.object({ tool, id: z.string().nullable() })).returns<void>(),
} as const
export interface WebViewEvents {
  webview: { tool: WebTool; state: 'loading' | 'loaded' | 'failed'; error?: string | undefined }
  /** The site asks for a device; the list grows as they are plugged in. `done` when it no longer does. The view is hidden meanwhile. */
  webviewDevices: { tool: WebTool; kind: 'serial' | 'usb' | 'hid'; devices: WebDevice[]; done: boolean }
}
