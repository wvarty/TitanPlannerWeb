/**
 * Whether this is a page in a web browser (apps/web), not a window of the desktop app. A browser has serial ports, WebSocket,
 * Bluetooth and USB, but no TCP or UDP, and can start no programs: what needs those is not offered there.
 * No imports: the 3D map's tile worker uses it too.
 */
const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
export const inBrowser = /Mozilla/.test(agent) && !/Electron|jsdom/.test(agent)

/** The Android app is the page of a browser with native parts (apps/mobile), which set this before the interface starts. */
export const nativeLinks = (): boolean => (globalThis as { tgcsNative?: unknown }).tgcsNative !== undefined
/** What there is here. */
export const can = {
  /** UDP and TCP */
  get net(): boolean { return !inBrowser || nativeLinks() },
  /** the ports are the page's to ask for, from the browser's own list */
  get askPorts(): boolean { return inBrowser && !nativeLinks() },
  /** Safari and Firefox have no Web Serial, nor has any browser on an iPhone or iPad, or for a page that came by http */
  get serial(): boolean { return !inBrowser || nativeLinks() || 'serial' in navigator },
}

/** Main answers `tile:` in the desktop app; in a browser public/sw.js of apps/web does. `z`, `x` and `y` may be a map's placeholders. */
export const tileUrl = (provider: string, z: number | string, x: number | string, y: number | string, browser = inBrowser): string =>
  `${browser ? `${location.origin}/tile/` : 'tile://'}${encodeURIComponent(provider)}/${z}/${x}/${y}`
