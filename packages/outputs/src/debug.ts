import type { debugMethods } from '@tgcs/core/api/debug.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'

const shown = (_: string, v: unknown) => (typeof v === 'bigint' ? String(v) : v instanceof Uint8Array ? [...v] : v)

/** TP MAVLinkInterface.cs debugmavlink, DebugPacket. */
export const debug: FeatureFactory<typeof debugMethods> = (ctx) => {
  let on = false
  ctx.onLink((link) => link.onFrame(({ frame }) => {
    if (on) console.log(`${frame.sysid}/${frame.compid} ${frame.name || frame.msgid} ${JSON.stringify(frame.data, shown)}`)
  }))
  return { handlers: { 'debug.mavlink': (m) => { on = m.on } } }
}
