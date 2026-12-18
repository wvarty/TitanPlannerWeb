/**
 * When the selected vehicle arms, its home is read back from it: mission item 0, where ArduPilot has just put the home it
 * armed at. TP MainV2.cs SerialReader ("Arm State change") and MAVLinkInterface.getWP.
 */
import { readItem } from '../link/missions.ts'
import { MAV_AUTOPILOT, MAV_TYPE } from '../mavlink/generated/enums.ts'
import type { FeatureFactory } from './feature.ts'

/** TP's SerialReader looks each time round its loop */
export const EVERY = 100

export const homeOnArm: FeatureFactory<Record<never, never>> = (ctx) => {
  // TP armedstatus: one for the app, so a switch to another vehicle that is armed already reads nothing
  let armedstatus = false
  const timer = setInterval(() => {
    const now = ctx.selected()
    if (!now) return
    const [link, v] = now
    if (!link.isOpen || link.playback || armedstatus === v.state.armed) return
    armedstatus = v.state.armed
    if (!armedstatus || v.apname === MAV_AUTOPILOT.INVALID || v.aptype === MAV_TYPE.GIMBAL || link.readOnly) return
    readItem(link, v, 0, 0).then(
      (home) => { v.state.HomeLocation = { lat: home.lat, lng: home.lng, alt: home.alt } },
      // TP shows this in a message box; here it is the HUD's warning, which does not stop the one flying
      () => { if (link.isOpen) v.state.messageHigh = `Failed to update home location (${v.sysid})` },
    )
  }, EVERY)
  return { handlers: {}, stop: () => clearInterval(timer) }
}
