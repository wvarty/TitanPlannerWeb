/** The handlers of core/src/api/services-logs.ts. */
import type { logsServicesMethods } from '@tgcs/core/api/services-logs.ts'
import { parseExpression } from '@tgcs/core/logs/expression.ts'
import { logEvents, logMissions, logModes, logParams, logPhotos, logTracks, thin } from '@tgcs/core/logs/index.ts'
import { analyzeLog } from '@tgcs/core/logs/analysis.ts'
import { fftSources, samplesOf, spectrogram, spectrum, wavSamples } from '@tgcs/core/logs/fft.ts'
import { drain, drive } from '@tgcs/core/logs/format.ts'
import { magOffsets } from '@tgcs/core/logs/mag.ts'
import { itemsFor, presets } from '@tgcs/core/logs/presets.ts'
import type { CallContext, Handlers } from '@tgcs/core/rpc/index.ts'
import type { Progress } from '@tgcs/core/api/link.ts'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Fetch } from '../http.ts'
import { convertLogs, pause, withLog } from './convert.ts'
import { LogDocs } from './docs.ts'
import { LogIndex } from './log-index.ts'
import { LogSessions } from './sessions.ts'

export interface LogServicePlatform {
  dataDir: string
  logDir: string
  fetch: Fetch
  signal: AbortSignal
  offline: () => boolean
}
export function logService(p: LogServicePlatform): { handlers: Handlers<typeof logsServicesMethods>; stop: () => void } {
  const logs = new LogSessions()
  const docs = new LogDocs(join(p.dataDir, 'logmessages'), p.fetch, p.signal, p.offline)
  const index = new LogIndex(p.logDir, join(p.dataDir, 'logindex.json'))
  const run = <T>(steps: Generator<number, T>, text: string, ctx: CallContext<Progress>): Promise<T> =>
    drive(steps, { signal: ctx.signal, pause, onProgress: (d) => ctx.progress({ percent: d * 100, text }) })
  return {
    stop: () => logs.closeAll(),
    handlers: {
      'logs.open': ({ path }, ctx) => logs.open(path, ctx),
      'logs.close': ({ id }) => logs.close(id),
      'logs.series': async (q, ctx) => ({ series: await logs.drawn(q, ctx) }),
      'logs.rows': (q) => logs.rows(q),
      'logs.rowAt': (q) => ({ row: logs.rowAt(q) }),
      'logs.modes': ({ id }) => logModes(logs.log(id)),
      'logs.events': ({ id }) => logEvents(logs.log(id)),
      'logs.params': ({ id }) => logParams(logs.log(id)),
      'logs.map': ({ id, most }) => {
        const log = logs.log(id)
        return { tracks: logTracks(log).map((t) => ({ ...t, points: thin(t.points, most) })), photos: logPhotos(log), missions: logMissions(log) }
      },
      'logs.presets': ({ id, all }) => {
        const log = logs.log(id)
        return presets().map((g) => ({ name: g.name, description: g.description, items: itemsFor(log, g) })).filter((g) => all || g.items.length > 0)
      },
      'logs.checkExpression': ({ expression }) => {
        try {
          parseExpression(expression)
          return null
        } catch (e) {
          return (e as Error).message
        }
      },
      'logs.docs': ({ id }) => {
        const { vehicle, firmware } = logs.info(id)
        return docs.get(vehicle, firmware ?? undefined)
      },
      'logs.fftSources': ({ id }) => fftSources(logs.log(id)),
      'logs.fft': async ({ id, source, size, from, to }, ctx) => {
        const samples = await run(samplesOf(logs.log(id), source, from, to), 'Reading the samples', ctx)
        return run(spectrum(samples, size), 'Working out the spectrum', ctx)
      },
      'logs.fftWav': async ({ path, size }) => drain(spectrum(wavSamples(await readFile(path)), size)),
      'logs.spectrogram': async ({ id, source, axis, size, from, to }, ctx) => {
        const samples = await run(samplesOf(logs.log(id), source, from, to), 'Reading the samples', ctx)
        return run(spectrogram(samples, axis, size), 'Working out the spectrogram', ctx)
      },
      'logs.analyze': ({ id }, ctx) => {
        const { name, size } = logs.info(id)
        return run(analyzeLog(logs.log(id), name, size), 'Analyzing the log', ctx)
      },
      'logs.magOffsets': ({ path }, ctx) => withLog(resolve(path), ctx, 'Reading the compasses', 0.5, (log) => magOffsets(log)),
      'logs.convert': (q, ctx) => convertLogs(q, ctx),
      'logs.index': ({ folder }, ctx) => index.list(ctx, folder),
      'logs.delete': async ({ paths, folder }) => {
        for (const path of paths) await logs.closePath(path)
        return index.remove(paths, folder)
      },
    },
  }
}
