/**
 * Logs: opening one of any kind (.bin, .log, .tlog, .ulg) and asking it for what a screen shows. The services keep the open
 * logs; the interface has an id. Times are ms since the vehicle started (a telemetry log: since its first packet); `bootTime`
 * makes them dates.
 */
import { z } from 'zod'
import type { MessageDoc } from '../logs/docs.ts'
import type { LogCommand, LogEvent, LogMode, LogParam, LogRow, LogTrack, LogTypeInfo, TrackPoint } from '../logs/query.ts'
import type { SeriesStats } from '../logs/series.ts'
import type { LogSummary } from '../logs/summary.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export interface OpenLogInfo {
  id: string
  path: string
  name: string
  kind: 'bin' | 'log' | 'ulog' | 'tlog'
  /** bytes, and those that were no message */
  size: number
  skipped: number
  /** messages */
  count: number
  /** ms since 1970 when the vehicle started; null when the log never had a GPS fix */
  bootTime: number | null
  start: number
  end: number
  /** "ArduCopter V4.6.0 (1234abcd)" */
  version: string
  vehicle: string
  frame: string
  /** as VehicleInfo has it; null when it doesn't say */
  firmware: string | null
  types: LogTypeInfo[]
}
/** What a line of a graph is: a field of a type ("IMU", "IMU[1]"), or an expression ("sqrt(MAG.MagX**2)"). */
const item = z.union([
  z.object({ type: z.string().min(1), field: z.string().min(1), /** "x2", "/1000 +5", "&12" */ modifier: z.string().optional() }),
  z.object({ expression: z.string().min(1).max(4000) }),
])
export type LogSeriesItem = z.infer<typeof item>
export interface LogSeries {
  x: Float64Array
  y: Float64Array
  unit: string
  /** of all the points from `from` to `to`, not only those sent */
  stats: SeriesStats
  /** why it can't be drawn; the arrays are empty */
  error?: string
}
export interface LogGraphPreset { name: string; description: string; /** what this log has of it; empty when nothing */ items: { text: string; type?: string; field?: string; expression?: string; right: boolean }[] }

/** One log of the Log Index. A damaged one (TP: "Can't be read") has the file's own facts only. */
export type LogIndexEntry = { path: string; name: string; /** from the log folder */ folder: string; size: number; modified: number } &
  ({ damaged: true } | ({ damaged: false } & LogSummary))
/** `logs`: those just read, so that a list can fill as they come */
export interface LogIndexProgress extends Progress { logs: LogIndexEntry[] }

/** A sensor the log has enough of for a spectrum: batches of fast samples (ISBH/ISBD), ACC and GYR messages, or IMU. */
export interface FftSource { id: string; /** "GYR1 batches" */ name: string; kind: 'batch' | 'raw' | 'imu'; sensor: 'ACC' | 'GYR'; instance: number; /** Hz */ rate: number; samples: number }
export interface FftResult {
  /** Hz */
  freq: Float64Array
  /** magnitude in the sensor's unit, and 20*log10 of it */
  axes: { name: string; magnitude: Float64Array; db: Float64Array }[]
  rate: number
  /** samples in each part, and how many parts were averaged. Smaller than asked for when the batches are. */
  size: number
  windows: number
}
export interface SpectrogramResult {
  /** ms, of each column */
  times: Float64Array
  freq: Float64Array
  /** dB: column after column, each of freq.length values */
  db: Float32Array
  rate: number
}
export type AnalysisStatus = 'GOOD' | 'WARN' | 'FAIL' | 'NA' | 'UNKNOWN'
/** TP's Auto Analysis. `text` is the report as TP's LogAnalyzer prints it. */
export interface LogAnalysis {
  facts: { name: string; value: string }[]
  tests: { name: string; status: AnalysisStatus; message: string }[]
  text: string
}
export interface MagOffsets { compass: string; /** the offsets the log was made with, where it says */ old: [number, number, number] | null; offsets: [number, number, number]; /** of the ellipsoid */ diagonals: [number, number, number]; offDiagonals: [number, number, number]; /** how far the points are from it, root mean square */ error: number; points: number }
/**
 * What a log can be turned into. `kmz`: TP's KML, zipped. `gpx`. `log`: a .bin as text. `csv`: every message, or the `types`
 * asked for. `param`. `waypoints`: each mission and the rally points. `mat`: MATLAB. `rinex`: raw GPS. `dashware`. `rtcm`: the
 * corrections a telemetry log has. `split`: a .bin in `pieces`. `anonymous`: positions moved by an unknown distance. `files`:
 * the files a log has in FILE messages.
 */
export const LOG_FORMATS = ['kmz', 'gpx', 'log', 'csv', 'param', 'waypoints', 'mat', 'rinex', 'dashware', 'rtcm', 'split', 'anonymous', 'files'] as const
export type LogFormatName = (typeof LOG_FORMATS)[number]

const id = z.string()
const fftSize = z.number().int().min(256).max(16_384).refine((n) => (n & (n - 1)) === 0, 'a power of 2')
const types = z.array(z.string().min(1))
export const logsServicesMethods = {
  /** Reads where its messages are. A gigabyte takes seconds; cancelling closes it. */
  'logs.open': method(z.object({ path: z.string() })).returns<OpenLogInfo, Progress>(),
  'logs.close': method(z.object({ id })).returns<void>(),
  /**
   * Lines of a graph from `from` to `to` (all of it when left out), each in at most four points per pixel of `width`, with the
   * lowest and highest of each kept. The whole line is read the first time, so zooming answers at once.
   */
  'logs.series': method(z.object({ id, items: z.array(item).min(1).max(64), from: z.number().optional(), to: z.number().optional(), width: z.number().int().min(1).max(20_000) }))
    .returns<{ series: LogSeries[] }, Progress>(),
  /** The table: rows `from` on of those of the types asked for, or of all with none. `total` is how many there are. */
  'logs.rows': method(z.object({ id, types, from: z.number().int().min(0), count: z.number().int().min(1).max(5000) }))
    .returns<{ total: number; rows: LogRow[]; /** the fields of each type among them */ fields: Record<string, string[]> }, Progress>(),
  /** Which row of that table is the first at or after a time, for a click on the graph. */
  'logs.rowAt': method(z.object({ id, types, timeMs: z.number() })).returns<{ row: number }>(),
  'logs.modes': method(z.object({ id })).returns<LogMode[]>(),
  /** EV, ERR and MSG messages; STATUSTEXT and arming in a telemetry log. */
  'logs.events': method(z.object({ id })).returns<LogEvent[]>(),
  'logs.params': method(z.object({ id })).returns<LogParam[]>(),
  /** For the map: the GPS and POS tracks, at most `most` points each, the photos and the missions. */
  'logs.map': method(z.object({ id, most: z.number().int().min(10).max(200_000).default(10_000) }))
    .returns<{ tracks: LogTrack[]; photos: TrackPoint[]; missions: LogCommand[][] }>(),
  /** TP's ready-made graphs. Without `all`, those this log has something for. */
  'logs.presets': method(z.object({ id, all: z.boolean().default(false) })).returns<LogGraphPreset[]>(),
  /** Says what is wrong with an expression; null when it is good. */
  'logs.checkExpression': method(z.object({ expression: z.string().max(4000) })).returns<string | null>(),
  /** ArduPilot's description of its messages and fields, with the names of their bits: what is on disk, fetched when there is none. */
  'logs.docs': method(z.object({ id })).returns<MessageDoc[] | null>(),
  'logs.fftSources': method(z.object({ id })).returns<FftSource[]>(),
  /** The average spectrum from `from` to `to`, of each axis. */
  'logs.fft': method(z.object({ id, source: z.string(), size: fftSize.default(1024), from: z.number().optional(), to: z.number().optional() })).returns<FftResult, Progress>(),
  /** A 16-bit PCM .wav's, as TP's FFT window takes one. */
  'logs.fftWav': method(z.object({ path: z.string(), size: fftSize.default(1024) })).returns<FftResult>(),
  'logs.spectrogram': method(z.object({ id, source: z.string(), axis: z.number().int().min(0).max(2), size: fftSize.default(1024), from: z.number().optional(), to: z.number().optional() }))
    .returns<SpectrogramResult, Progress>(),
  'logs.analyze': method(z.object({ id })).returns<LogAnalysis, Progress>(),
  /** TP's Mag Offsets from Log: for each compass of a .bin, .log or .tlog. */
  'logs.magOffsets': method(z.object({ path: z.string() })).returns<MagOffsets[], Progress>(),
  /**
   * Turns logs into other files, beside each log with its name (`folder`: there instead). One that fails doesn't stop the
   * rest. Cancelled, the file being written goes.
   */
  'logs.convert': method(z.object({
    paths: z.array(z.string()).min(1), to: z.enum(LOG_FORMATS), folder: z.string().optional(),
    types: z.array(z.string().min(1)).optional(), pieces: z.number().int().min(2).max(100).optional(),
    /** degrees each position of an anonymous log is moved; else some distance between half a degree and two */
    offset: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
  })).returns<{ files: string[]; failed: { path: string; error: string }[] }, Progress>(),
  /** Every log under the log folder, newest first. Reads the new and changed ones; stopped, those read are remembered. */
  'logs.index': method(z.object({ folder: z.string().optional() })).returns<LogIndexEntry[], LogIndexProgress>(),
  /** Deletes logs of the folder that was listed, each with what is named after it ("00.tlog.jpg") and a .tlog's .rlog. */
  'logs.delete': method(z.object({ paths: z.array(z.string()).min(1), folder: z.string().optional() })).returns<{ deleted: number; failed: string[] }>(),
} as const
