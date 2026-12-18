/** Opens a log of any kind. */
import { BinLog } from './bin.ts'
import type { DataLog, OpenOptions } from './format.ts'
import type { ByteSource } from './source.ts'
import { TextLog } from './text.ts'
import { TlogLog } from './tlog.ts'

const ULOG = [0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35]
/** By what is in it; a telemetry log by its name, as it has no mark. */
export async function openLog(source: ByteSource, name: string, o: OpenOptions = {}): Promise<DataLog> {
  const b = source.read(0, 16)
  if (ULOG.every((x, i) => b[i] === x)) return (await import('./ulog.ts')).ULog.open(source, o)
  if (/\.(tlog|rlog)$/i.test(name)) return TlogLog.open(source, o)
  if (b[0] === 0xa3 && b[1] === 0x95) return BinLog.open(source, o)
  // a .bin whose start was lost is still one
  return /\.bin$/i.test(name) ? BinLog.open(source, o) : TextLog.open(source, o)
}
export * from './format.ts'
export * from './names.ts'
export * from './query.ts'
export * from './series.ts'
export { BinLog } from './bin.ts'
export { recordLine, TextLog } from './text.ts'
export { TlogLog } from './tlog.ts'
export { bytesSource, type ByteSource } from './source.ts'
