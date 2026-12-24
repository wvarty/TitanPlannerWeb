/** Points of interest and their file: a line for each, "lat\tlng\tname\t#RRGGBB". TP Utilities/POI.cs. */
export interface Poi {
  lat: number
  lng: number
  name: string
  /** #RRGGBB; undefined for the accent's */
  color?: string | undefined
}
const COLOR = /^#[0-9a-f]{6}$/i
/** A name as a line of the file can hold it. */
/** What stands out from a POI's disc, its outline and the dot in it: dark on a light one, white on any other. TP GMapMarkerPOI.Draw */
export function poiInk(color: string | undefined): string {
  const hex = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color ?? '')
  if (!hex) return '#FFFFFF'
  const [r, g, b] = hex.slice(1).map((h) => parseInt(h, 16)) as [number, number, number]
  return r * 0.299 + g * 0.587 + b * 0.114 > 200 ? '#282C32' : '#FFFFFF'
}
export const poiName = (name: string): string => name.split(/[\t\r\n]+/).join(' ').trim() || 'POI'
/** Two are the same when the file would say the same of them, whatever their color. */
const key = (p: Poi): string => `${p.lat}\t${p.lng}\t${p.name}`
const num = (s: string): number => (/^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(s) ? Number(s) : NaN)

export const writePois = (pois: readonly Poi[]): string => pois.map((p) => `${key(p)}${p.color ? `\t${p.color.toUpperCase()}` : ''}\r\n`).join('')

/** Adds a file's points to those there are. One with the position and name of another is left out and counted. */
export function mergePois(held: readonly Poi[], text: string): { pois: Poi[]; added: number; skipped: number } {
  const keys = new Set(held.map(key)), pois = [...held]
  let skipped = 0
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const [lat, lng, name, color] = line.split('\t')
    if (lat === undefined || lng === undefined || name === undefined) continue
    const p: Poi = { lat: num(lat), lng: num(lng), name: poiName(name), ...(color && COLOR.test(color) && { color: color.toUpperCase() }) }
    // TP takes any number; one off the globe can't be drawn
    if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)) continue
    if (keys.has(key(p))) skipped++
    else {
      keys.add(key(p))
      pois.push(p)
    }
  }
  return { pois, added: pois.length - held.length, skipped }
}
