import { cubeidMethods } from '../api/cubeid.ts'
import { crc32 } from '../firmware/crc.ts'
import { MAV_COMPONENT } from '../mavlink/generated/enums.ts'
import type { FeatureFactory } from './feature.ts'
import { flashing } from './flashing.ts'

const CHUNK = 252
/** It asks for the next piece by its place. TP asks again every second, with the start too, until it has them all. */
export const cubeid: FeatureFactory<typeof cubeidMethods> = (ctx) => {
  const busy = new Set<string>()
  return {
    handlers: {
      'cubeid.update': async ({ vehicle, data, slow }, call) => {
        const [link, v] = ctx.at(vehicle)
        if (v.compid !== MAV_COMPONENT.MAV_COMP_ID_ODID_TXRX_1) throw new Error("This isn't a CubeID. Pick its Remote ID component first.")
        if (!link.isOpen || link.playback || link.readOnly) throw new Error('Not connected')
        if (busy.has(vehicle)) throw new Error('It is being updated already')
        busy.add(vehicle)
        try {
          if (slow) await link.transport?.setBaud?.(57600)
          const start = { target_system: v.sysid, target_component: v.compid, size: data.length, crc: crc32(data) }
          await flashing(ctx, () => new Promise<void>((resolve, reject) => {
            let offset: number | undefined
            const piece = () => {
              const part = new Uint8Array(253)
              part.set(data.subarray(offset!, offset! + CHUNK))
              link.send('ENCAPSULATED_DATA', { seqnr: Math.floor(offset! / CHUNK), data: [...part] }, v)
            }
            const report = () => call.progress({ percent: offset === undefined ? -1 : Math.min(100, (offset / data.length) * 100), text: `Updating ${offset ?? 0} of ${data.length}${offset === undefined ? ', waiting for the CubeID' : ''}` })
            const ask = () => {
              link.send('CUBEPILOT_FIRMWARE_UPDATE_START', start, v)
              if (offset !== undefined) piece()
              report()
            }
            const timer = setInterval(ask, 1000)
            const offs = [
              () => clearInterval(timer),
              link.subscribe('CUBEPILOT_FIRMWARE_UPDATE_RESP', v, (r) => {
                offset = r.offset
                report()
                if (offset >= data.length) end()
                else piece()
              }),
              link.onClosed(() => end(new Error('The connection was lost. Update it again.'))),
            ]
            const end = (e?: Error) => {
              offs.forEach((f) => f())
              if (e) reject(e)
              else resolve()
            }
            call.signal.addEventListener('abort', () => end(new Error('Canceled. The CubeID waits for a firmware until it is updated.')), { once: true })
            ask()
          }))
        } finally {
          busy.delete(vehicle)
        }
      },
    },
  }
}
