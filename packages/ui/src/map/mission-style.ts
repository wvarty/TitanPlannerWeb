/** The rules a mission is drawn by, for the 2D maps and the 3D one. */
import { DEFAULT_STYLE, readMissionStyle, type MissionStyle } from '@tgcs/core/mission/overlay.ts'
import { readSetting } from '../stores/settings.ts'
import { amount, token } from '../theme/tokens.ts'

/** TP's rules with the theme's colors in place of TP's, by what each is for. */
export function themedStyle(): MissionStyle {
  const of: Readonly<Record<string, string>> = { yellow: token('map.route.line'), red: token('map.route.unknown'), orange: token('map.route.bookmark'), lightskyblue: token('map.route.return'), '#b4ff00': token('map.route.landing') }
  return {
    segments: DEFAULT_STYLE.segments.map((r) => ({ ...r, ...(r.color && { color: of[r.color] ?? r.color }), ...(r.color === 'yellow' && { width: amount('map.route.width') }) })),
    markers: DEFAULT_STYLE.markers.map((r) => (r.circle === '#ffffff40' ? { ...r, circle: token('map.route.circle') } : r)),
  }
}
/** TP's rules, or the person's own in place of all of them (TP's setting missionstyle), as they are now. */
export const missionStyle = (): MissionStyle => {
  const json = readSetting('missionstyle', '')
  return (json && readMissionStyle(json)) || themedStyle()
}
