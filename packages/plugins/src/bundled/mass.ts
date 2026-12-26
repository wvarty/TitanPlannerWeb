import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import type { CommandAnswer, LatLng, Plugin, PluginHost, VehicleRef } from '../api.ts'

/** Asks, does it to every vehicle at once, and says what each answered. TP swallows what fails. */
async function all(host: PluginHost, what: string, run: (v: VehicleRef) => Promise<CommandAnswer | void>): Promise<void> {
  const { vehicles } = host
  if (!vehicles.length) return host.ui.message(what, 'No vehicle is connected')
  if (!await host.ui.confirm(what, `${what} on ${vehicles.length === 1 ? 'the one vehicle that is' : `all ${vehicles.length} vehicles that are`} connected?`, what)) return
  const answers = await Promise.all(vehicles.map(async (v) => {
    const who = `${v.sysid}/${v.compid}`
    try {
      const a = await run(v)
      return { ok: !a || a.outcome === 'accepted', text: `${who}: ${a?.text ?? 'sent'}` }
    } catch (e) {
      return { ok: false, text: `${who}: ${e instanceof Error ? e.message : String(e)}` }
    }
  }))
  const text = answers.map((a) => a.text).join('\n')
  if (answers.every((a) => a.ok)) host.ui.toast(what, text, 'good')
  else await host.ui.message(what, text)
}
/** TP Plugins/example14-mass.cs */
export const manifest = { name: 'mass Control', version: '0.1', author: 'Michael Oborne', permissions: ['vehicle.send' as const], settings: [] }
export const plugin: Plugin = {
  loaded(host) {
    const mode = (name: string) => ({ label: name, onSelect: () => all(host, name, (v) => host.mavlink.setMode(name, v)) })
    host.ui.addMapMenu({
      label: 'Mass',
      items: [
        { label: 'Arm', onSelect: () => all(host, 'Arm', (v) => host.mavlink.arm(true, { vehicle: v })) },
        { label: 'Arm(Force)', onSelect: () => all(host, 'Arm(Force)', (v) => host.mavlink.arm(true, { force: true, vehicle: v })) },
        mode('GUIDED'), mode('AUTO'), mode('TAKEOFF'),
        { label: 'TakeOff (2m)', onSelect: () => all(host, 'TakeOff (2m)', (v) => host.mavlink.command(MAV_CMD.TAKEOFF, [0, 0, 0, 0, 0, 0, 2], v)) },
        { label: 'Fly To', onSelect: (at: LatLng) => all(host, 'Fly To, 50 m above home', (v) => host.mavlink.flyTo(at, 50, v)) },
      ],
    })
  },
}
