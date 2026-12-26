/** The 3D map's settings, under TP's keys. TP Map3DSettings.cs. */
import { useMemo } from 'react'
import { readSetting, useSettingsFrom } from '../stores/index.ts'

export type CameraMode = 'chase' | 'fpv'
/** TP's, but for `hud`: by the maintainer the HUD is over the view from the vehicle until it is turned off, where TP has it off */
export const defaults = {
  cameraDist: 0.8, cameraHeight: 0.2, cameraAngle: 0, scale: 1, fov: 60, stlPath: '', heading: true, navBearing: true, gpsHeading: true, turnRadius: true, trail: false,
  fpv: false, smooth: true, clouds: 50, nerds: false, hud: true, markerSize: 40, adsbSize: 500, color: '#FF0000',
}
export type Map3DSettings = typeof defaults
export const keys: Record<Exclude<keyof Map3DSettings, 'color'>, string> = {
  cameraDist: 'map3d_camera_dist', cameraHeight: 'map3d_camera_height', cameraAngle: 'map3d_camera_angle', scale: 'map3d_mav_scale', fov: 'map3d_fov', stlPath: 'map3d_plane_stl_path',
  heading: 'map3d_show_heading', navBearing: 'map3d_show_nav_bearing', gpsHeading: 'map3d_show_gps_heading', turnRadius: 'map3d_show_turn_radius', trail: 'map3d_show_trail', fpv: 'map3d_fpv_mode',
  smooth: 'map3d_smooth_movement', clouds: 'map3d_cloud_density', nerds: 'map3d_stats_for_nerds', hud: 'map3d_hud_overlay', markerSize: 'map3d_waypoint_marker_size', adsbSize: 'map3d_adsb_size',
}
export const COLOR = 'map3d_mav_color'
/** what earlier versions of TP called two of them */
const older: Partial<Record<keyof Map3DSettings, string>> = { scale: 'map3d_plane_scale' }

/** .NET's Color.ToArgb: a signed number */
export const toArgb = (hex: string): number => (0xff000000 | parseInt(hex.slice(1), 16)) | 0
export const fromArgb = (n: number): string => `#${((n >>> 0) & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

export function readMap3D(): Map3DSettings {
  const s = { ...defaults } as Record<string, unknown>
  for (const [name, key] of Object.entries(keys)) {
    const old = older[name as keyof Map3DSettings]
    const fallback = defaults[name as keyof Map3DSettings]
    const value = readSetting(key, old ? readSetting(old, fallback) : fallback)
    s[name] = typeof value === 'number' && !Number.isFinite(value) ? fallback : value
  }
  const all = s as unknown as Map3DSettings
  all.color = fromArgb(readSetting(COLOR, readSetting('map3d_plane_color', toArgb(defaults.color))))
  all.fov = clamp(all.fov, 10, 150)
  return all
}
/** Read again when one of them changes */
export function useMap3D(): Map3DSettings {
  const raw = useSettingsFrom('map3d_')
  return useMemo(readMap3D, [raw])
}
export const cameraMode = (s: Map3DSettings): CameraMode => (s.fpv ? 'fpv' : 'chase')
