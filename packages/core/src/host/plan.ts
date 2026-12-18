/** The PLAN screen's part of the link host. TP FlightPlanner.cs getWPs, saveWPs, saveWPsFast and setasMission. */
import type { planMethods, TransferProgress } from '../api/plan.ts'
import { writeMissionFast } from '../link/mission-fast.ts'
import { MISSION_FILES, packMission, unpackMission } from '../link/mission-ftp.ts'
import { isLegacy, keep, readLegacy, writeLegacy } from '../link/mission-legacy.ts'
import { LOCATION_COMMANDS } from '../mavlink/generated/enums.ts'
import { readMission, writeMission } from '../link/missions.ts'
import type { MissionItem } from '../mission/item.ts'
import type { CallContext } from '../rpc/index.ts'
import type { FeatureFactory } from './feature.ts'

/** TP reads these files in packets of this many bytes. */
const FTP_READ = 110

export const planFeature: FeatureFactory<typeof planMethods> = (host) => {
  const reporter = (ctx: CallContext<TransferProgress>, start: Pick<TransferProgress, 'method' | 'total'>) => {
    const state: TransferProgress = { percent: 0, text: '', done: 0, ...start }
    return (change: Partial<TransferProgress>) => ctx.progress({ ...Object.assign(state, change) })
  }
  /** Why it goes the standard way instead; the person's own Cancel ends it. */
  const failed = (ctx: { signal: AbortSignal }, e: unknown, what: string): string => {
    if (ctx.signal.aborted) throw e
    return `${what} over MAVFTP failed: ${e instanceof Error ? e.message : String(e)}`
  }
  return {
    handlers: {
      'plan.read': async ({ vehicle, type, ftp }, ctx) => {
        const [link, v] = host.at(vehicle)
        const say = reporter(ctx, { method: ftp ? 'MAVFTP' : 'Standard', total: undefined })
        const emit = () => host.emit('mission', { key: v.key, type })
        if (type !== 0 && isLegacy(v, type)) {
          say({ method: 'Standard' })
          const items = await readLegacy(link, v, type, ctx.signal, say)
          emit()
          return items
        }
        if (ftp) {
          try {
            say({ percent: -1, text: 'Getting the file' })
            const data = await host.ftp(vehicle).getFile(MISSION_FILES[type], { burst: true, readSize: FTP_READ, signal: ctx.signal, onProgress: (text, percent) => say({ text, percent }) })
            const { items } = unpackMission(data)
            keep(v, type, items)
            say({ percent: 100, done: items.length, total: items.length })
            emit()
            return items
          } catch (e) {
            say({ method: 'Standard', percent: 0, text: failed(ctx, e, 'Reading') })
          }
        }
        const off = link.subscribe('MISSION_COUNT', v, (d) => { if (d.mission_type === type) say({ total: d.count }) })
        try {
          const items = await readMission(link, v, type, ctx.signal, ({ percent, text }) => say({ percent, text, done: Number(/^Getting WP (\d+)$/.exec(text)?.[1] ?? 0) }))
          // what was there beyond its end is gone
          keep(v, type, items)
          say({ percent: 100, done: items.length, total: items.length })
          emit()
          return items
        } finally {
          off()
        }
      },
      'plan.write': async ({ vehicle, type, items, method }, ctx) => {
        const [link, v] = host.at(vehicle)
        const total = items.length
        const say = reporter(ctx, { method, total })
        const step = ({ percent, text }: { percent: number; text: string }) => say({ percent, text, done: percent >= 100 ? total : Math.round((percent * total) / 100) })
        const standard = () => writeMission(link, v, type, items, ctx.signal, step)
        if (link.readOnly) throw new Error('This link is read only')
        say({})
        if (type !== 0 && isLegacy(v, type)) {
          say({ method: 'Standard' })
          await writeLegacy(link, v, type, items, ctx.signal, step)
        } else if (method === 'Fast') {
          if (type !== 0) throw new Error('Only available for missions')
          await writeMissionFast(link, v, items, ctx.signal, (done) => say({ done, percent: Math.floor((done * 100) / total), text: `Setting WP ${done - 1}` }))
        } else if (method === 'MAVFTP') {
          try {
            const ftp = host.ftp(vehicle), path = MISSION_FILES[type]
            await ftp.uploadFile(path, packMission(items, type), { signal: ctx.signal, onProgress: (text, percent) => say({ text, percent }) })
            // the vehicle answers the last packet before it has looked at the mission, and says nothing if it refuses it
            say({ text: 'Checking what the vehicle has', percent: 100 })
            const { items: back } = unpackMission(await ftp.getFile(path, { burst: true, readSize: FTP_READ, signal: ctx.signal }))
            if (!sameItems(back, items, type)) throw new Error('The vehicle did not take the file')
            keep(v, type, items)
          } catch (e) {
            say({ method: 'Standard', percent: 0, done: 0, text: failed(ctx, e, 'Writing') })
            await standard()
          }
        } else await standard()
        say({ percent: 100, done: total })
        host.emit('mission', { key: v.key, type })
      },
      'plan.take': ({ vehicle, type, items }) => {
        const [, v] = host.at(vehicle)
        keep(v, type, items)
        host.emit('mission', { key: v.key, type })
      },
      'plan.places': ({ vehicle, home, tracker }) => {
        const [, v] = host.at(vehicle)
        if (home) v.state.PlannedHomeLocation = home
        if (tracker) v.state.TrackerLocation = tracker
      },
    },
  }
}
/** The same commands at the same places. Home is the vehicle's own, and what it doesn't use of a command it doesn't keep. */
const sameItems = (a: readonly MissionItem[], b: readonly MissionItem[], type: number): boolean => a.length === b.length && a.every((x, i) => {
  const y = b[i]!
  const place = LOCATION_COMMANDS.has(x.command) && !(type === 0 && i === 0)
  return x.command === y.command && (!place || (Math.abs(x.lat - y.lat) < 2e-7 && Math.abs(x.lng - y.lng) < 2e-7))
})
