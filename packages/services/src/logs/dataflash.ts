/** Just enough of a dataflash log, binary or text, to tell whose it is, read a piece at a time. TP reads it with DFLogBuffer. */
import { BinLog } from '@tgcs/core/logs/index.ts'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { FileSource } from './source.ts'

export interface LogFacts { params: Map<string, number>; messages: string[]; simulated: boolean }
const WANTED = ['SYSID_THISMAV', 'MAV_SYSID', 'BRD_SERIAL_NUM']
const MESSAGES = 100

export async function readFacts(path: string, text: boolean, signal: AbortSignal): Promise<LogFacts> {
  const facts: LogFacts = { params: new Map(), messages: [], simulated: false }
  const param = (name: string, value: number) => {
    if (WANTED.includes(name) && !facts.params.has(name)) facts.params.set(name, value)
  }
  if (text) {
    for await (const line of createInterface({ input: createReadStream(path, { encoding: 'latin1', signal }), crlfDelay: Infinity })) {
      const m = /^(PARM|MSG|SIM), *(.*)$/.exec(line)
      if (!m) continue
      const values = m[2]!.split(/, */)
      if (m[1] === 'SIM') facts.simulated = true
      // a time, or before that had one, the name at once
      else if (m[1] === 'PARM') param(...((/^\d+$/.test(values[0]!) ? [values[1] ?? '', Number(values[2])] : [values[0]!, Number(values[1])]) as [string, number]))
      else if (facts.messages.length < MESSAGES) facts.messages.push(m[2]!)
    }
    return facts
  }
  const source = await FileSource.open(path)
  try {
    const log = await BinLog.open(source, { signal, pause: () => new Promise((r) => void setImmediate(r)) })
    facts.simulated = log.counts.has('SIM')
    for (const r of log.of('PARM')) param(r.text('Name') ?? '', r.number('Value'))
    for (const r of log.of('MSG')) {
      if (facts.messages.length >= MESSAGES) break
      facts.messages.push(r.text('Message') ?? '')
    }
    return facts
  } finally {
    await source.close()
  }
}
