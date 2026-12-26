/**
 * Places to start the simulator at. TP SITL.cs: the first is built in, the rest are the person's, under `sitl_saved_locations`.
 * ArduPilot's own follow those, by the maintainer.
 */
import { ardupilotPlaces } from './ardupilot-places.ts'

export interface Place { Name: string; Lat: number; Lng: number; Heading: number }
export const firstPlace: Place = { Name: 'Apollo XI Field', Lat: 34.174424, Lng: -118.480992, Heading: 324 }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export function parsePlaces(json: string): Place[] {
  try {
    const list: unknown = JSON.parse(json || '[]')
    if (!Array.isArray(list)) return []
    return (list as Partial<Place>[]).filter((p): p is Place => typeof p?.Name === 'string' && Number.isFinite(p.Lat) && Number.isFinite(p.Lng))
      .map((p) => ({ Name: p.Name, Lat: p.Lat, Lng: p.Lng, Heading: Number.isFinite(p.Heading) ? p.Heading : 0 }))
      .filter((p) => !same(p.Name, firstPlace.Name))
  } catch {
    return []
  }
}
/** ArduPilot's, which can't be removed. */
export const givenPlaces: readonly Place[] = ardupilotPlaces.map(([Name, Lat, Lng, Heading]) => ({ Name, Lat, Lng, Heading }))
/** The first, the person's own, then ArduPilot's: one of those the person has a place of the same name as gives way to it. */
export const allPlaces = (own: readonly Place[]): Place[] => [firstPlace, ...own, ...givenPlaces.filter((g) => !own.some((p) => same(p.Name, g.Name)))]
/** One of the same name, whatever its case, is replaced. */
export const addPlace = (list: readonly Place[], p: Place): Place[] => [...list.filter((x) => !same(x.Name, p.Name)), p]
export function checkName(text: string): string | undefined {
  if (!text.trim()) return 'Location name cannot be empty.'
  return same(text.trim(), firstPlace.Name) ? 'Cannot overwrite the default Apollo XI Field location.' : undefined
}
export const checkHeading = (text: string): string | undefined => (/^\s*\d+(\.\d+)?\s*$/.test(text) && Number(text) <= 360 ? undefined : 'Enter a heading from 0 to 360.')
