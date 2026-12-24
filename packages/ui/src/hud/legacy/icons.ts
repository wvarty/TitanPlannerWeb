/** TP's own pictures for the state of the battery, the GPS, the vibration and the EKF (ExtLibs/Controls/Resources, HUD.cs GetIcon). */
const files = import.meta.glob<string>('./icons/*.png', { eager: true, query: '?url', import: 'default' })
const images = new Map<string, HTMLImageElement>()
const waiting = new Set<() => void>()
/** Told once a picture that was missing is there, to draw again. */
export const onIcon = (f: () => void): (() => void) => {
  waiting.add(f)
  return () => { waiting.delete(f) }
}
/** The picture, once it is loaded. */
export function icon(name: string): HTMLImageElement | undefined {
  let image = images.get(name)
  if (!image) {
    image = new Image()
    image.onload = () => { for (const f of waiting) f() }
    image.src = files[`./icons/${name}.png`] ?? ''
    images.set(name, image)
  }
  return image.complete && image.naturalWidth ? image : undefined
}
export const batteryIcon = (remaining: number): string => `batt_${remaining > 75 ? 4 : remaining > 50 ? 3 : remaining > 25 ? 2 : 1}`
const fixes = ['nogps_wide', 'nofix_wide', '2dfix_wide', '3dfix_wide', '3ddgps_wide', 'rtkfloat_wide', 'rtkfixed_wide']
export const gpsIcon = (fix: number): string => fixes[fix] ?? 'unknown'
export const vibeIcon = (v: readonly number[]): string => `vibe_${v.some((x) => x > 60) ? 'red' : v.some((x) => x > 30) ? 'yellow' : 'green'}`
export const ekfIcon = (v: number): string => `ekf_${v > 0.8 ? 'red' : v > 0.5 ? 'yellow' : 'green'}`
