/** Writing parameters by name: core/src/params/write-by-name.ts on a link. */
import type { paramsMethods } from '../api/params.ts'
import { LinkError } from '../link/index.ts'
import { MAV_AUTOPILOT, MAV_PARAM_TYPE } from '../mavlink/generated/enums.ts'
import { writeBatch, writeByName, type ParamPort } from '../params/write-by-name.ts'
import type { Feature, HostContext } from './feature.ts'

export const params = (ctx: HostContext): Feature<typeof paramsMethods> => ({
  handlers: {
    'params.counts': ({ vehicle }) => {
      const [, { params: list }] = ctx.at(vehicle)
      return { reported: list.totalReported, received: list.size }
    },
    'params.writeByName': async ({ vehicle, values }, { signal, progress }) => {
      const [link, v] = ctx.at(vehicle)
      if (link.readOnly) throw new LinkError('This link is read only')
      if (v.apname !== MAV_AUTOPILOT.ARDUPILOTMEGA) throw new LinkError('Only ArduPilot takes a parameter it doesn\'t list')
      const stopping = new AbortController()
      const halt = () => stopping.abort()
      const off = link.onClosed(halt)
      signal.addEventListener('abort', halt)
      if (signal.aborted) halt()
      const stop = stopping.signal
      const port: ParamPort = {
        set: (name, value) => {
          link.send('PARAM_SET', { target_system: v.sysid, target_component: v.compid, param_id: name, param_type: MAV_PARAM_TYPE.REAL32, param_value: value }, v)
          link.noteParamSet(v)
        },
        onAnswer(answer) {
          const offs = [link.subscribe('PARAM_VALUE', v, (d) => answer(d.param_id)), link.subscribe('PARAM_ERROR', v, (d) => answer(d.param_id, d.error))]
          return () => offs.forEach((f) => f())
        },
      }
      try {
        // a longer name would be cut to another one
        const tooLong = values.filter((p) => p.name.length > 16).map((p) => p.name)
        const named = new Map(values.filter((p) => p.name.length <= 16).map((p) => [p.name, p.value]))
        const out = await link.exclusive(`${v.key}:writebyname`, () => writeByName(named, (batch, pass) => {
          progress({ percent: -1, text: `Writing ${batch.length} parameter${batch.length === 1 ? '' : 's'} the vehicle doesn't list, pass ${pass}` })
          return writeBatch(port, batch, pass, stop)
        }, stop))
        return { ...out, missing: [...out.missing, ...tooLong], canceled: out.canceled || stop.aborted }
      } finally {
        off()
        signal.removeEventListener('abort', halt)
      }
    },
  },
})
