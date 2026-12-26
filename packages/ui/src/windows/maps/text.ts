import type { MapArea, MapProvider, PackImport, PackInfo } from '@tgcs/core/api/services.ts'

export const spaced = (n: number): string => n.toLocaleString('en-US')
export const plural = (n: number, one: string, many = `${one}s`): string => `${spaced(n)} ${n === 1 ? one : many}`
/** TP OfflineMapPack.FormatSize */
export function formatSize(bytes: number): string {
  if (bytes >= 2 ** 30) return `${(bytes / 2 ** 30).toFixed(2)} GB`
  if (bytes >= 2 ** 20) return `${(bytes / 2 ** 20).toFixed(1)} MB`
  if (bytes >= 2 ** 10) return `${(bytes / 2 ** 10).toFixed(0)} KB`
  return `${bytes} B`
}
const rad = Math.PI / 180
function km(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const h = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)))
}
/** Through its middle. TP OfflineMapPack.GetSizeKm */
export function sizeKm(a: MapArea): { width: number; height: number } {
  const lat = (a.north + a.south) / 2
  const lng = (a.west + a.east) / 2
  return { width: km(lat, a.west, lat, a.east), height: km(a.south, lng, a.north, lng) }
}
const short = (n: number): string => String(Number(n.toFixed(1)))
export const sizeText = (a: MapArea): string => {
  const { width, height } = sizeKm(a)
  return `${short(width)} by ${short(height)} km`
}
/** TP TilePrefetcherMenu's name for an area */
export const areaName = (a: MapArea): string => `Area ${((a.north + a.south) / 2).toFixed(4)}, ${((a.west + a.east) / 2).toFixed(4)}`
/** TP OfflineMapsForm.ExportSelected */
export function packName(names: readonly string[]): string {
  const first = (names[0] ?? '') + (names.length > 1 ? ` +${names.length - 1} more` : '')
  // eslint-disable-next-line no-control-regex
  return `${first.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/\.+$/, '') || 'offline-maps'}.mappack`
}
export const coverage = (s: { tiles: number; expected: number }): number => (s.expected ? Math.min(1, s.tiles / s.expected) : 0)
export const whole = (share: number): boolean => share >= 0.999
/** 100% only when it is all there */
export const percent = (share: number): string => `${whole(share) ? 100 : Math.min(99, Math.floor(share * 100))}%`
const two = (n: number): string => String(n).padStart(2, '0')
export const day = (ms: number, withTime = false): string => {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}${withTime ? ` ${two(d.getHours())}:${two(d.getMinutes())}` : ''}`
}

const LISTED = 12
const known = (providers: readonly MapProvider[], id: string) => providers.some((p) => p.id === id || p.layers?.includes(id))
/** What is in a pack, before it is imported. TP OfflineMapsForm.ImportPack */
export function packText(info: PackInfo, providers: readonly MapProvider[]): string {
  const lines = [`${plural(info.tiles, 'tile')} in file`]
  if (info.areas.length) {
    for (const a of info.areas.slice(0, LISTED)) lines.push(`    ${a.name}  (${a.provider}, zoom ${a.minZoom}–${a.maxZoom})`)
    if (info.areas.length > LISTED) lines.push(`    …and ${info.areas.length - LISTED} more`)
  } else lines.push(`Map sources: ${info.providers.join(', ')}`)
  const unknown = [...new Set([...info.providers, ...info.areas.map((a) => a.provider)])].filter((p) => !known(providers, p))
  if (unknown.length) lines.push('', `This computer has no map source named ${unknown.join(', ')}. Those tiles will be copied but cannot be displayed.`)
  return [...lines, '', 'Import into the map cache? Tiles already present are kept as they are.'].join('\n')
}
export const importText = (r: PackImport): string =>
  `${r.cancelled ? 'Import cancelled. ' : ''}${plural(r.added, 'tile')} copied, ${spaced(r.skipped)} ${r.skipped === 1 ? 'was' : 'were'} already present.` +
  (r.areas.length && !r.cancelled ? `\n${plural(r.areas.length, 'area')} added to the list.` : '') +
  (r.ignored ? `\n${plural(r.ignored, 'other file')} in the pack ${r.ignored === 1 ? 'was' : 'were'} left out.` : '')

/** The highest zoom to offer: TP's 20, but not one that would ask for more tiles than this by default. */
const DEFAULT_TILES = 20_000
export function defaultMaxZoom(zooms: readonly { zoom: number; tiles: number }[]): number {
  let total = 0
  let best = zooms[0]?.zoom ?? 0
  for (const z of zooms) {
    total += z.tiles
    if (z.zoom > 20 || total > DEFAULT_TILES) break
    best = z.zoom
  }
  return best
}
