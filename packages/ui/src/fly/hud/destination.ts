/** Where what the vehicle flies to is, as seen from it: for a mark held there in the HUD's picture. The same target as the 3D map's. */
import { useMemo } from 'react'
import type { FastState } from '@tpn/core/api/link.ts'
import { navigationTarget, scenePoints, targetPoints, type GroundAt, type ScenePoint } from '@tpn/core/map3d/mission.ts'
import { MAV_FRAME } from '@tpn/core/mavlink/generated/enums.ts'
import { bearingOf, distanceOf, type LatLngAlt } from '@tpn/core/mission/geodesy.ts'
import type { MissionItem } from '@tpn/core/mission/item.ts'
import { followsTerrain, toAsl } from '@tpn/core/mission/items.ts'
import type { HudData } from '../../hud/data.ts'
import { targetLabel } from '../../hud/titan/rules.ts'
import { ground, useGround } from '../../plan/ground.ts'
import { useItems, useSelectedVehicle } from '../../stores/index.ts'

type Fields = Readonly<Record<string, unknown>>
type Items = readonly { seq: number; item: MissionItem }[]
const isSet = (p: { lat: number; lng: number } | undefined): boolean => p !== undefined && (p.lat !== 0 || p.lng !== 0)

/** What it is on its way to in its auto, guided and return modes; LAND comes down where it is. */
export function goingTo(state: Fields, items: Items, guided: MissionItem | undefined): ScenePoint | undefined {
  const mode = String(state['mode'] ?? ''), home = state['HomeLocation'] as LatLngAlt | undefined
  if (!home || !isSet(home) || mode.toLowerCase() === 'land') return undefined
  // home is there without a mission too
  const back: ScenePoint = { lat: home.lat, lng: home.lng, alt: home.alt, frame: MAV_FRAME.GLOBAL, kind: 'home', label: 'H', onRoute: false }
  const points = [back, ...scenePoints(undefined, undefined, items), ...targetPoints(mode, guided, undefined, home.alt)]
  return navigationTarget(mode, Math.round(Number(state['wpno'] ?? 0)), points)
}

/** in meters: nearer than this the positions' own errors would throw the mark about */
const NEAREST = 5
/**
 * Its bearing and elevation from the vehicle. Heights count from home, as the vehicle's own does: one over the terrain has the
 * ground's height there against that at home, and is nowhere until both are known.
 */
export function seenFrom(at: { lat: number; lng: number; alt: number }, to: ScenePoint, home: LatLngAlt, groundAt: GroundAt): { bearing: number; elevation: number } | undefined {
  if (!isSet(at)) return undefined
  let under: number | undefined
  if (followsTerrain(to.frame)) {
    const there = groundAt(to.lat, to.lng), here = groundAt(home.lat, home.lng)
    if (there === undefined || here === undefined) return undefined
    under = home.alt + there - here
  }
  const up = toAsl(to.alt, to.frame, home.alt, under) - (home.alt + at.alt)
  const away = distanceOf(at, to)
  return Math.hypot(away, up) < NEAREST ? undefined : { bearing: bearingOf(at, to), elevation: (Math.atan2(up, away) * 180) / Math.PI }
}

export function useDestination(state: Fields, fast: FastState | undefined): HudData['destination'] {
  const items = useItems(0), guided = useSelectedVehicle()?.guided
  const { mode, wpno, HomeLocation: home } = state
  const to = useMemo(() => goingTo({ mode, wpno, HomeLocation: home }, items, guided), [mode, wpno, home, items, guided])
  const version = useGround()
  const [lat, lng, alt] = (['lat', 'lng', 'alt'] as const).map((k) => Number(fast?.[k] ?? state[k] ?? 0)) as [number, number, number]
  return useMemo(() => {
    void version
    const seen = to && seenFrom({ lat, lng, alt }, to, home as LatLngAlt, (a, b) => ground.at({ lat: a, lng: b }))
    return seen && { ...seen, label: to.kind === 'home' ? 'HOME' : targetLabel(String(mode), Number(wpno)) }
  }, [to, home, mode, wpno, lat, lng, alt, version])
}
