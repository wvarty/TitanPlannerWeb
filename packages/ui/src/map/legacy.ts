import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import type { LatLngAlt } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import type { MissionOverlay } from '@tgcs/core/mission/overlay.ts'
import { SEGMENT, type Segment } from '@tgcs/core/mission/segments.ts'

const isPoint = (i: MissionItem) => i.command > 0 && i.command < MAV_CMD.LAST && i.command !== MAV_CMD.DO_SET_ROI && i.command !== MAV_CMD.ROI && (i.lat !== 0 || i.lng !== 0)
/**
 * The older look, TP's setting UseWPOverlay2 off: from waypoint to waypoint in the order of the list, whatever the jumps
 * and loiters, and dashed from home and back to it. ExtLibs/Maps/WPOverlay.cs RegenerateWPRoute.
 */
export function legacyOverlay(overlay: MissionOverlay, home: LatLngAlt | undefined, items: readonly MissionItem[]): MissionOverlay {
  const points = items.filter(isPoint)
  const leg = (a: LatLngAlt, b: LatLngAlt, flags: number): Segment => {
    // a spline keeps its curve
    const curve = overlay.segments.find((s) => s.kind === 'spline' && s.path.at(-1)?.lat === b.lat && s.path.at(-1)?.lng === b.lng)
    const path = curve?.path ?? [a, b].map(({ lat, lng, alt }) => ({ lat, lng, alt }))
    return { kind: 'straight', flags, start: undefined, end: undefined, path, midpoint: undefined }
  }
  const segments = points.slice(1).map((p, i) => leg(points[i]!, p, 0))
  const [first, last] = [points[0], points.at(-1)]
  if (home && first && last) segments.unshift(leg(home, first, SEGMENT.ALTERNATE), leg(last, home, SEGMENT.ALTERNATE))
  return { ...overlay, segments }
}
