import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import type { MissionItem, Plugin } from '../api.ts'

const servo = (output: number, pwm: number): MissionItem => ({ command: MAV_CMD.DO_SET_SERVO, frame: 0, p1: output, p2: pwm, p3: 0, p4: 0, lat: 0, lng: 0, alt: 0 })
/** TP Plugins/example2-menu.cs: a sample that adds servo commands at both ends of the plan. TP then deletes the second one it has just added. */
export const manifest = { name: 'Small stuff', version: '0.10', author: 'EOSBandi', permissions: ['plan' as const], settings: [] }
export const plugin: Plugin = {
  loaded(host) {
    host.ui.addPlanMenu({
      label: 'Fix mission top/bottom',
      onSelect: async () => {
        const text = await host.ui.prompt('Enter Angle', 'This will be the heading', '0')
        if (text === null) return
        const angle = Number(text)
        if (text.trim() === '' || !Number.isFinite(angle)) return host.ui.message('Enter Angle', `${text} is not a number`)
        await host.plan.add([servo(9, angle), servo(10, 1000)], 0)
        await host.plan.add([servo(9, 1000), servo(10, 1000)])
      },
    })
  },
}
