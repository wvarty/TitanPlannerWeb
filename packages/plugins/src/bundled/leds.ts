import type { Plugin, PluginHost } from '../api.ts'

type Rgb = [number, number, number]
/** TP example15-leds.cs Rainbow */
export function rainbow(progress: number): Rgb {
  const div = Math.abs(progress % 1) * 6
  const up = Math.trunc((div % 1) * 255), down = 255 - up
  return ([[255, up, 0], [down, 255, 0], [0, 255, up], [0, down, 255], [up, 0, 255], [255, 0, down]] as Rgb[])[Math.trunc(div)]!
}
/** LED_CONTROL, https://mavlink.io/en/messages/ardupilotmega.html#LED_CONTROL: every LED, the color in the first three bytes. TP sends it to 1/1 whatever is connected. */
const led = (host: PluginHost, rgb: Rgb) => host.mavlink.send('LED_CONTROL', { target_system: host.vehicle?.sysid, target_component: host.vehicle?.compid, instance: 255, pattern: 0, custom_len: 3, custom_bytes: rgb })
const colors: [string, Rgb][] = [['Red', [255, 0, 0]], ['Green', [0, 255, 0]], ['Blue', [0, 0, 255]], ['White', [255, 255, 255]], ['Black', [0, 0, 0]]]

export const manifest = { name: 'LED Control', version: '0.1', author: 'Michael Oborne', permissions: ['vehicle.send' as const], settings: [] }
export const plugin: Plugin = {
  loaded(host) {
    // another color ends the rainbow, which takes ten seconds
    let turn = 0
    const set = (rgb: Rgb) => {
      turn++
      return led(host, rgb)
    }
    host.ui.addMapMenu({
      label: 'LED',
      items: [...colors.map(([label, rgb]) => ({ label, onSelect: () => set(rgb) })), {
        label: 'Rainbow',
        onSelect: async () => {
          const mine = ++turn
          for (let i = 0; i <= 200 && turn === mine; i++) {
            await led(host, rainbow(i / 200))
            await new Promise<void>((r) => { setTimeout(r, 50) })
          }
        },
      }],
    })
  },
}
