/**
 * Whether this is a page in a web browser (apps/web), not a window of the desktop app. A browser has serial ports, WebSocket,
 * Bluetooth and USB, but no TCP or UDP, and can start no programs: what needs those is not offered there.
 * No imports: the 3D map's tile worker uses it too.
 */
const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
export const inBrowser = /Mozilla/.test(agent) && !/Electron|jsdom/.test(agent)

/** Main answers `tile:` in the desktop app; in a browser public/sw.js of apps/web does. `z`, `x` and `y` may be a map's placeholders. */
export const tileUrl = (provider: string, z: number | string, x: number | string, y: number | string, browser = inBrowser): string =>
  `${browser ? `${location.origin}/tile/` : 'tile://'}${encodeURIComponent(provider)}/${z}/${x}/${y}`
