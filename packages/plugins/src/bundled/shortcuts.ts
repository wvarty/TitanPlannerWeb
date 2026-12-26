import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import type { CommandAnswer, Plugin } from '../api.ts'

/** TP Plugins/Shortcuts/ShortcutsPlugin.cs. RTL is Alt+H there, which shows the HUD's marks here; "Stabalize" is no mode, so TP's Alt+S does nothing. */
export const manifest = { name: 'Shortcuts', version: '0.1', author: 'Michael Oborne', permissions: ['vehicle.send' as const], settings: [] }
export const plugin: Plugin = {
  loaded(host) {
    const key = (keys: string, what: string, run: () => Promise<CommandAnswer | void>) => host.ui.addShortcut(keys, what, async () => {
      if (!host.vehicle) return
      try {
        const a = await run()
        host.ui.toast(what, a?.text, !a || a.outcome === 'accepted' ? 'good' : 'bad')
      } catch (e) {
        host.ui.toast(what, e instanceof Error ? e.message : String(e), 'bad')
      }
    })
    for (const [keys, mode] of [['Alt+A', 'Auto'], ['Alt+G', 'Loiter'], ['Alt+U', 'AltHold'], ['Alt+S', 'Stabilize'], ['Alt+R', 'RTL']] as const) key(keys, `Change the mode to ${mode}`, () => host.mavlink.setMode(mode))
    key('Alt+T', 'Take off to 2 m', () => host.mavlink.command(MAV_CMD.TAKEOFF, [0, 0, 0, 0, 0, 0, 2]))
    key('Alt+L', 'Land', () => host.mavlink.command(MAV_CMD.LAND, [0, 0, 0, 0, 0, 0, 0]))
    // the others stay with the transmitter: https://mavlink.io/en/messages/common.html#RC_CHANNELS_OVERRIDE
    key('Alt+0', 'Throttle to 1000 for a moment (RC override)', () => host.mavlink.send('RC_CHANNELS_OVERRIDE', {
      target_system: host.vehicle!.sysid, target_component: host.vehicle!.compid, ...Object.fromEntries([1, 2, 4, 5, 6, 7, 8].map((n) => [`chan${n}_raw`, 65535])), chan3_raw: 1000,
    }))
  },
}
