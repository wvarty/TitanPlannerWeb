/** Finds a place by its name. TP asks the map's own geocoder, OpenStreetMap's for its default (OpenStreetMapProvider.cs GeocoderUrlFormat). */
import { get, type Fetch } from './http.ts'

export interface Place { name: string; lat: number; lng: number }
// https://operations.osmfoundation.org/policies/nominatim/: no more than one a second, and only when a person asks
const EVERY_MS = 1000
// a test has its own
const server = process.env['TGCS_GEOCODER'] ?? 'https://nominatim.openstreetmap.org'
let last = 0

export async function geocode(fetch: Fetch, query: string, signal?: AbortSignal): Promise<Place | null> {
  const wait = last + EVERY_MS - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  signal?.throwIfAborted()
  last = Date.now()
  const url = `${server}/search?${new URLSearchParams({ q: query, format: 'jsonv2', limit: '1' }).toString()}`
  const { data } = await get(fetch, url, { signal, headers: { Accept: 'application/json' }, timeout: 15_000 })
  const [first] = JSON.parse(new TextDecoder().decode(data)) as { display_name?: string; lat?: string; lon?: string }[]
  const lat = Number(first?.lat), lng = Number(first?.lon)
  return first && Number.isFinite(lat) && Number.isFinite(lng) ? { name: first.display_name ?? query, lat, lng } : null
}
