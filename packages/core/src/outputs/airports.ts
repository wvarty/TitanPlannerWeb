/** The airports on the maps, from ourairports.com's list. TP ExtLibs/Utilities/Airports.cs. */
import { distanceOf, type LatLng } from '../mission/geodesy.ts'

export interface Airport extends LatLng {
  name: string
  /** meters: how far its circle goes */
  radius: number
}
/** TP Airports.proximity: those this near the middle of the map are shown */
export const PROXIMITY = 100_000

/** A line of CSV; a quote in a quoted field is doubled. */
function fields(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) out.push(m[1] !== undefined ? m[1].replaceAll('""', '"') : m[2] ?? '')
  return out
}
/** TP ReadOurairports: the ones with a four-letter code that are not small, for helicopters or seaplanes, or closed. */
export function readOurAirports(csv: string): (LatLng & { name: string })[] {
  return csv.split(/\r?\n/).slice(1).flatMap((line) => {
    const [, ident = '', type = '', name = '', lat = '', lng = ''] = fields(line)
    if (ident.length !== 4 || /small_airport|seaplane_base|heliport|closed/.test(type) || lat === '' || lng === '') return []
    return [{ lat: Number(lat), lng: Number(lng), name }]
  })
}
/** TP GMapMarkerAirport: 3 nautical miles (5559 m) in Australia, 9 km elsewhere. */
export const airportRadius = (p: LatLng): number => (p.lat < -10 && p.lng > 109 && p.lng < 180 ? 5559 : 9000)
export const airportsNear = (all: readonly (LatLng & { name: string })[], center: LatLng): Airport[] =>
  all.filter((a) => distanceOf(a, center) < PROXIMITY).map((a) => ({ ...a, radius: airportRadius(a) }))
