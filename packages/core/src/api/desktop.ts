/** The main process: settings, windows, dialogs, files the person picked. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { LaunchRequest } from '../link/command-line.ts'
import type { ThemeSource } from '../theme/index.ts'
import { platformMethods } from './platform.ts'
import { webviewMethods, type WebViewEvents } from './webview.ts'

const filters = z.array(z.object({ name: z.string(), extensions: z.array(z.string()) })).default([])
export interface AppInfo {
  version: string
  platform: 'darwin' | 'win32' | 'linux'
  /** what runs it, and its version: "Electron 40.1.0", "Chrome 143" */
  runtime: string
  /** where TP keeps its data: logs, tiles, parameter caches */
  dataDir: string
  logDir: string
  /** the app's own logs, not the flights' */
  appLogDir: string
  /** the app's own tests run it */
  test?: boolean
}
/** A line one of the app's processes or windows wrote to its console. */
export interface LogLine { time: number; source: string; level: 'info' | 'warning' | 'error'; text: string }
export const desktopMethods = {
  'app.info': method(z.object({})).returns<AppInfo>(),
  /** What the command line, a document opened with the app, or a second start of it asked for since this was last called. */
  'app.takeLaunches': method(z.object({})).returns<LaunchRequest[]>(),
  'settings.all': method(z.object({})).returns<Record<string, string>>(),
  /** null removes it */
  'settings.set': method(z.object({ values: z.record(z.string(), z.string().nullable()) })).returns<void>(),
  /** Named sets of settings, TP's configuration profiles; `current` is the one in use. */
  'profiles.list': method(z.object({})).returns<{ names: string[]; current: string }>(),
  /** Keeps the settings in use under the name, replacing one that has it, and goes on with that one. */
  'profiles.save': method(z.object({ name: z.string() })).returns<void>(),
  'profiles.load': method(z.object({ name: z.string() })).returns<void>(),
  /** Every setting of the profile in use back to its default; the app closes and starts again. */
  'settings.reset': method(z.object({})).returns<void>(),
  /** A custom.displayview beside the app, as TP has for its Custom layout, or null. */
  'layout.custom': method(z.object({})).returns<string | null>(),
  /** The person's own themes, in the data folder's themes folder. docs/themes.md */
  'themes.list': method(z.object({})).returns<ThemeSource[]>(),
  'log.recent': method(z.object({})).returns<LogLine[]>(),
  /** Text of a file the person chose, or null when they cancelled. */
  'file.open': method(z.object({ title: z.string(), filters })).returns<{ name: string; path: string; text: string } | null>(),
  /** The bytes of files the person chose. A shape file brings those that belong to it: .dbf, .prj and .cpg. `folder` is where the window opens. */
  'file.openFiles': method(z.object({ title: z.string(), filters, folder: z.string().optional(), multiple: z.boolean().default(false) })).returns<{ folder: string; files: { name: string; data: Uint8Array }[] } | null>(),
  /** A file the app was asked to open: from the system, the command line, or dropped on the window. */
  'file.read': method(z.object({ path: z.string().regex(/\.(waypoints|txt|mission|param|parm|stl)$/i) })).returns<{ name: string; data: Uint8Array }>(),
  'file.save': method(z.object({ title: z.string(), name: z.string(), filters, text: z.string(), folder: z.string().optional(), /** other text for a file that ends in this: { mission: ... } */ byExtension: z.record(z.string(), z.string()).optional(), /** in place of the text */ data: z.instanceof(Uint8Array).optional() })).returns<{ path: string } | null>(),
  /** `save` is a name to offer for a new file, which somebody else will write. `folder` is where the window opens. */
  'file.choosePath': method(z.object({ title: z.string(), filters, directory: z.boolean().default(false), save: z.string().optional(), folder: z.string().optional() })).returns<string | null>(),
  /** As choosePath, for as many files as are picked; none when it is closed. */
  'file.choosePaths': method(z.object({ title: z.string(), filters, folder: z.string().optional() })).returns<string[]>(),
  'window.popOut': method(z.object({ view: z.string(), title: z.string(), width: z.number(), height: z.number() })).returns<void>(),
  /** From a window of its own: shows one of the app's windows (ui windows/registry.ts) in the main window, which comes to the front. */
  'window.inMain': method(z.object({ id: z.string() })).returns<void>(),
  'window.fullScreen': method(z.object({ on: z.boolean().optional() })).returns<boolean>(),
  'shell.openExternal': method(z.object({ url: z.url({ protocol: /^https?$/ }) })).returns<void>(),
  'shell.showItem': method(z.object({ path: z.string() })).returns<void>(),
  /** Opens a folder of the app's data, made if it isn't there yet. */
  'shell.openDataFolder': method(z.object({ folder: z.enum(['tiles', 'srtm', 'themes']) })).returns<void>(),
  /** Ends a Bluetooth search (Web Bluetooth's `requestDevice`) with one of those found, or with none. */
  'bluetooth.choose': method(z.object({ id: z.string().nullable() })).returns<void>(),
  ...webviewMethods,
  ...platformMethods,
  'clipboard.write': method(z.object({ text: z.string() })).returns<void>(),
} as const
export interface DesktopEvents extends WebViewEvents {
  /** there is something to take: `app.takeLaunches` */
  launch: Record<string, never>
  /** to the main window: another window asks for one of the app's windows, `window.inMain` */
  show: { window: string }
  /** the Bluetooth radios a search has found so far */
  bluetooth: { devices: { id: string; name: string }[] }
  settings: Record<string, string | null>
  /** a file in the themes folder changed: `themes.list` */
  themes: Record<string, never>
  log: LogLine
}
