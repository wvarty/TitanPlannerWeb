/**
 * A camera as what it looks at, from how far and from which side, and how one such view goes over into another: what the map's
 * changes of view are worked out with. Nothing here knows of the map.
 */
export interface View {
  /** what is looked at; meters above sea level */
  lat: number
  lng: number
  alt: number
  /** meters from the eye to it */
  d: number
  /** degrees: the way the camera looks over the ground, and its tilt as MapLibre counts it, 0 straight down and 90 level */
  bearing: number
  pitch: number
  roll: number
  /** the camera's angle of view, top to bottom, in degrees */
  fov: number
}
const RAD = Math.PI / 180, AROUND = 40075016.686

export const away = (from: { lat: number; lng: number }, bearing: number, meters: number): { lat: number; lng: number } =>
  ({ lat: from.lat + (Math.cos(bearing * RAD) * meters) / 111_320, lng: from.lng + (Math.sin(bearing * RAD) * meters) / (111_320 * Math.cos(from.lat * RAD)) })
/** A place as the map can have it: within its latitudes, and once round. What is worked out by distances can be past either. */
export const onMap = <P extends { lat: number; lng: number }>(p: P): P =>
  ({ ...p, lat: Math.max(-85, Math.min(85, Number.isFinite(p.lat) ? p.lat : 0)), lng: Number.isFinite(p.lng) ? ((((p.lng + 180) % 360) + 360) % 360) - 180 : 0 })
/** Where the eye is. From far out and at a tilt that is past the map's edge: it is kept on it. */
export function eyeOf(v: View): { lat: number; lng: number; alt: number } {
  return onMap({ ...away(v, v.bearing + 180, v.d * Math.sin(v.pitch * RAD)), alt: v.alt + v.d * Math.cos(v.pitch * RAD) })
}
/** MapLibre's zoom for an eye that far from the middle of a view `height` pixels high, and the distance for a zoom. */
export const zoomOf = (d: number, fov: number, lat: number, height: number): number => Math.log2((AROUND * Math.cos(lat * RAD) * height) / 2 / (Math.tan((fov * RAD) / 2) * 512 * d))
export const distanceOf = (zoom: number, fov: number, lat: number, height: number): number => (AROUND * Math.cos(lat * RAD) * height) / 2 / (Math.tan((fov * RAD) / 2) * 512 * 2 ** zoom)

/** Slow, fast, slow. */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/**
 * The view `k` of the way from one to another, 0 to 1. The size things are drawn at goes evenly through its doublings, whatever
 * the two angles of view; the place looked at moves as fast across the screen all the way, so mostly while the view is wide,
 * and the turn takes the short way round.
 */
export function blend(a: View, b: View, k: number): View {
  const fov = a.fov + (b.fov - a.fov) * k, half = (f: number) => Math.tan((f * RAD) / 2)
  const from = 1 / (a.d * half(a.fov)), grows = 1 / (b.d * half(b.fov)) / from
  const u = Math.abs(Math.log(grows)) < 1e-3 ? k : (1 - grows ** -k) / (1 - 1 / grows)
  const turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180
  return {
    lat: a.lat + (b.lat - a.lat) * u, lng: a.lng + (b.lng - a.lng) * u, alt: a.alt + (b.alt - a.alt) * u, d: 1 / (from * grows ** k * half(fov)),
    bearing: a.bearing + turn * k, pitch: a.pitch + (b.pitch - a.pitch) * k, roll: a.roll + (b.roll - a.roll) * k, fov,
  }
}
