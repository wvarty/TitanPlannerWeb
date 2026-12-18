/** Which vehicles the 3D map can show, with what model, and how to read a tailsitter's attitude. TP Map3D.Vehicles.cs. */
import type { map3dMethods, SceneVehicle } from '../api/map3d.ts'
import type { Vehicle } from '../link/index.ts'
import { expectedFrame } from '../map3d/attitude.ts'
import { modelFor } from '../map3d/model.ts'
import { positionKnown, type PositionReport } from '../map3d/place.ts'
import { MAV_VTOL_STATE } from '../mavlink/generated/enums.ts'
import { MSG_ID } from '../mavlink/generated/messages.ts'
import { isQuadPlane } from '../state/modes.ts'
import type { FeatureFactory } from './feature.ts'

const EVERY = 250
/** EXTENDED_SYS_STATE isn't streamed by default; older than this its VTOL state stands for nothing */
const VTOL_FRESH = 3000

export function sceneVehicle(v: Vehicle): SceneVehicle {
  const report = (id: number, lat: string, lng: string, fix?: string): PositionReport | undefined => {
    const f = v.lastFrames.get(id)
    const d = f?.data as Record<string, number> | undefined
    return f && d && { time: f.time, lat: d[lat]!, lng: d[lng]!, ...(fix && { fix: d[fix]! }) }
  }
  const beat = v.lastFrames.get(MSG_ID.HEARTBEAT)
  const now = beat?.time ?? v.link.now()
  const out: SceneVehicle = {
    key: v.key,
    known: positionKnown(now, report(MSG_ID.GLOBAL_POSITION_INT, 'lat', 'lon'), report(MSG_ID.GPS_RAW_INT, 'lat', 'lon', 'fix_type'),
      report(MSG_ID.HIGH_LATENCY2, 'latitude', 'longitude')),
    model: modelFor(v.aptype, v.params.value('Q_ENABLE') === 1),
  }
  if (!isQuadPlane(v) || !((v.params.value('Q_TAILSIT_ENABLE') ?? 0) > 0)) return out
  const ext = v.lastFrames.get(MSG_ID.EXTENDED_SYS_STATE)
  const vtol = ext && now - ext.time < VTOL_FRESH ? v.state.vtol_state : MAV_VTOL_STATE.UNDEFINED
  const mode = (beat?.data as { custom_mode?: number } | undefined)?.custom_mode
  out.tailsitter = { expect: mode === undefined ? 'either' : expectedFrame(mode, vtol), hoverAngle: 90 + (v.params.value('Q_TRIM_PITCH') ?? 0) }
  return out
}

export const map3d: FeatureFactory<typeof map3dMethods> = (ctx) => {
  const all = () => ctx.links().flatMap((l) => l.visibleVehicles.map(sceneVehicle))
  let last = '[]'
  const timer = setInterval(() => {
    const now = all()
    const text = JSON.stringify(now)
    if (text === last) return
    last = text
    ctx.emit('map3d', now)
  }, EVERY)
  return { handlers: { 'map3d.vehicles': all }, stop: () => clearInterval(timer) }
}
