/** Reads and sets what the OSD's screens 5 and 6 show. TP Utilities/OsdTuningSlotProvider.cs. */
import type { OsdSlot } from '../api/osd.ts'
import { osdMethods } from '../api/osd.ts'
import { CancelledError, LinkError, TimeoutError, type Link } from '../link/index.ts'
import { OSD_PARAM_CONFIG_ERROR } from '../mavlink/generated/enums.ts'
import type { FeatureFactory } from './feature.ts'

const GAP = 20
/** A vehicle without these screens answers none: TP waits 10 s twice, whatever came before. */
const WAIT = 1500
const RETRIES = 2
/** Requests of one reading or writing are told from those of the next, whose answers may still come. TP counts from 1 each time. */
let request = Math.floor(Math.random() * 0x7fffffff)

const check = (link: Link) => {
  if (!link.isOpen || link.playback) throw new LinkError('Not connected')
  if (link.readOnly) throw new LinkError('This link is read only')
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const osd: FeatureFactory<typeof osdMethods> = (ctx) => ({
  handlers: {
    'osd.slots': async ({ vehicle }, { signal, progress }) => {
      const [link, v] = ctx.at(vehicle)
      check(link)
      const left = new Map<string, { screen: number; index: number }>()
      for (const screen of [5, 6]) for (let index = 1; index <= 9; index++) left.set(`${screen}/${index}`, { screen, index })
      const found: OsdSlot[] = []
      const asked = new Map<number, string>()
      let heard: number
      const stop = link.subscribe('OSD_PARAM_SHOW_CONFIG_REPLY', v, (r) => {
        const key = asked.get(r.request_id), slot = key === undefined ? undefined : left.get(key)
        if (key === undefined || !slot) return
        heard = Date.now()
        left.delete(key)
        // an empty slot is answered with an error
        found.push({ ...slot, name: r.result === OSD_PARAM_CONFIG_ERROR.OSD_PARAM_SUCCESS ? r.param_id : '' })
        progress({ percent: Math.floor((found.length * 100) / 18), text: 'Fetching Param Names' })
      })
      try {
        for (let n = 0; n <= RETRIES && left.size > 0; n++) {
          for (const [key, slot] of [...left]) {
            if (signal.aborted) throw new CancelledError()
            asked.set(++request, key)
            link.send('OSD_PARAM_SHOW_CONFIG', { request_id: request, target_system: v.sysid, target_component: v.compid, osd_screen: slot.screen, osd_index: slot.index }, v)
            await sleep(GAP)
          }
          heard = Date.now()
          while (left.size > 0 && Date.now() - heard < WAIT) {
            if (signal.aborted) throw new CancelledError()
            await sleep(GAP)
          }
        }
      } finally {
        stop()
      }
      if (found.length === 0) throw new TimeoutError('The vehicle did not answer for the parameters of screens 5 and 6')
      return found.sort((a, b) => a.screen - b.screen || a.index - b.index)
    },
    'osd.setSlots': async ({ vehicle, slots }, { signal, progress }) => {
      const [link, v] = ctx.at(vehicle)
      check(link)
      const out: { screen: number; index: number; ok: boolean; error?: string }[] = []
      for (const [i, s] of slots.entries()) {
        if (signal.aborted) break
        progress({ percent: Math.floor((i * 100) / slots.length), text: `Screen ${s.screen} Slot ${s.index}: ${s.name}` })
        const id = ++request
        try {
          const result = await link.request<number>({
            what: `Screen ${s.screen} Slot ${s.index}`, timeout: 5000, retries: 0, signal,
            send: () => link.send('OSD_PARAM_CONFIG', {
              request_id: id, min_value: s.min, max_value: s.max, increment: s.increment, target_system: v.sysid, target_component: v.compid,
              osd_screen: s.screen, osd_index: s.index, param_id: s.name, config_type: s.type,
            }, v),
            expect: (done) => [link.subscribe('OSD_PARAM_CONFIG_REPLY', v, (r) => {
              if (r.request_id === id) done(r.result)
            })],
          })
          const ok = result === OSD_PARAM_CONFIG_ERROR.OSD_PARAM_SUCCESS
          out.push({ screen: s.screen, index: s.index, ok, ...(!ok && { error: 'Update Failed' }) })
        } catch (e) {
          if (signal.aborted) break
          out.push({ screen: s.screen, index: s.index, ok: false, error: e instanceof TimeoutError ? 'The vehicle did not answer' : String(e instanceof Error ? e.message : e) })
        }
      }
      return out
    },
  },
})
