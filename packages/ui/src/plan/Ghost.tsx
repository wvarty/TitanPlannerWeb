import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { toAsl } from '@tgcs/core/mission/items.ts'
import { LEGACY_STYLE, markerColor, markerStyle } from '@tgcs/core/mission/overlay.ts'
import type { LatLngAlt } from '@tgcs/core/state/geo.ts'
import { useMapMode } from '../map/camera.ts'
import { useGround } from '../map/heights.ts'
import { MapMarker, useMap, useMissionStyle, type LngLat } from '../map/index.ts'
import { sceneOf } from '../map/scene3d.ts'
import { readField, useSetting } from '../stores/index.ts'
import { useTouch } from '../stores/form.ts'
import { token, useAmount } from '../theme/tokens.ts'
import { usePlan, usePlanScreen } from './context.ts'
import { useDrawing } from './drawing.ts'
import { ground as planGround } from './ground.ts'

/** how much of its line is seen, as of the mark itself (MapView.css), by the maintainer; how far from the pointer the ground found under it may be */
const SEEN = 0.5, NEAR = 12
const SCENE = 'plan-ghost'

/**
 * What a press on the map would add, under the pointer while the map is seen at an angle: the next waypoint with its number, at
 * the height the bar's altitude gives it, or the rally point with its R, each on its line to the ground and half seen through.
 * Nothing for the fence. By the maintainer (F-106): TP's map has none.
 */
export function Ghost() {
  const map = useMap()
  const plan = usePlan()
  const [mode] = useMapMode()
  const touch = useTouch()
  const pick = usePlanScreen((s) => s.pick !== undefined), drawing = useDrawing((s) => s.corners !== undefined)
  const [at, setAt] = useState<LngLat>()
  const [, again] = useState(0)
  const rally = plan.type === 2
  // where a press adds one: not while a place is being picked for something else, or a polygon drawn
  const adds = mode !== '2d' && (plan.type === 0 || rally) && !pick && !drawing && !touch
  useEffect(() => {
    if (!adds) return
    let frame = 0, next: LngLat | undefined
    const put = () => {
      frame = 0
      setAt(next)
    }
    const later = () => { frame ||= requestAnimationFrame(put) }
    const move = (e: MapMouseEvent) => {
      const { target, buttons, ctrlKey, metaKey, altKey } = e.originalEvent
      // over the bare map with nothing held, as a press that adds is; and over the ground, not the sky
      const back = map.project(e.lngLat)
      next = target instanceof HTMLCanvasElement && !buttons && !ctrlKey && !metaKey && !altKey && Math.hypot(back.x - e.point.x, back.y - e.point.y) < NEAR ? { lat: e.lngLat.lat, lng: e.lngLat.lng } : undefined
      later()
    }
    const out = () => {
      next = undefined
      later()
    }
    map.on('mousemove', move)
    map.on('mousedown', out)
    map.on('mouseout', out)
    return () => {
      map.off('mousemove', move)
      map.off('mousedown', out)
      map.off('mouseout', out)
      cancelAnimationFrame(frame)
      setAt(undefined)
    }
  }, [map, adds])

  // with Verify Height the altitude is over the ground there, which is asked for as the press itself does (edit.ts addHere)
  const verify = plan.settings.verifyHeight
  useEffect(() => {
    if (!at || !verify || planGround.at(at) !== undefined) return
    const timer = setTimeout(() => { planGround.fetch([at]).then(() => again((n) => n + 1), () => undefined) }, 120)
    return () => clearTimeout(timer)
  }, [at, verify])

  const heights = useGround()
  const item = at && adds ? plan.editor.previewAt(at) : undefined
  // as the layers have theirs (MissionLayer.tsx missionHeights, RallyLayer): above the ground at home, the plan's or the vehicle's
  const under = at ? map.queryTerrainElevation([at.lng, at.lat]) ?? undefined : undefined
  const home = rally ? readField<LatLngAlt>('HomeLocation') : plan.home
  const reference = home && (home.lat !== 0 || home.lng !== 0) ? heights(home) ?? home.alt : undefined
  const top = item && toAsl(item.alt, item.frame, reference ?? under ?? 0, under)
  const line = useMemo(() => (at && top !== undefined && under !== undefined && top - under > 1 ? { lat: at.lat, lng: at.lng, top, foot: under } : undefined), [at, top, under])
  useEffect(() => () => { sceneOf(map).set(SCENE, undefined) }, [map])
  useEffect(() => {
    sceneOf(map).set(SCENE, line && { lines: [{
      path: [{ lat: line.lat, lng: line.lng, alt: line.top }, { lat: line.lat, lng: line.lng, alt: line.foot }],
      color: token(rally ? 'map.rally.background' : 'map.route.line'), width: 1.5, opacity: (rally ? 0.6 : 0.45) * SEEN,
    }] })
  }, [map, line, rally])

  const byKind = useAmount('map.waypoint.byKind') > 0
  const [current] = useSetting('UseWPOverlay2', true)
  const own = useMissionStyle(), style = current ? own : LEGACY_STYLE
  if (!at || !item || top === undefined) return null
  return (
    <MapMarker at={at} alt={top}>
      {rally ? <div className="wpm rally ghost" aria-hidden>R</div> : (
        <div className="wpm ghost" aria-hidden style={byKind ? { background: markerColor(markerStyle(item.command, style).marker) } : undefined}>{plan.editor.rows.length + 1}</div>
      )}
    </MapMarker>
  )
}
