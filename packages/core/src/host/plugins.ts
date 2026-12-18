import type { pluginLinkMethods } from '../api/plugins.ts'
import { messageByName } from '../mavlink/payload.ts'
import type { FeatureFactory } from './feature.ts'

/** TP MAVLinkInterface.sendPacket, for plugins. */
export const plugins: FeatureFactory<typeof pluginLinkMethods> = (ctx) => ({
  handlers: {
    'vehicle.sendMessage': ({ vehicle, name, fields }) => {
      const [link, v] = ctx.at(vehicle)
      const def = messageByName(name)
      if (!def) throw new Error(`There is no message ${name}`)
      const unknown = Object.keys(fields).find((f) => !def.fields.some((d) => d.name === f))
      if (unknown) throw new Error(`${name} has no field ${unknown}`)
      if (!link.send(def.name, fields as Record<string, never>, v)) throw new Error(link.readOnly ? 'This link is read only' : 'The connection is closed')
    },
  },
})
