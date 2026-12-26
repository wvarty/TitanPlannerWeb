import { useCallback, useState } from 'react'
import type { ParamMeta } from '@tgcs/core/params/metadata.ts'
import { sortEnables } from '@tgcs/core/params/names.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { broughtBy, doubled, stateLine, withChange, type Changes } from '@tgcs/core/tuning/changes.ts'
import type { TuningPage } from '@tgcs/core/tuning/pages.ts'
import { confirm, showMessage } from '../../../components/index.ts'
import { useMeta } from '../../../params/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'

const none: Changes = new Map()
export interface Waiting {
  changes: Changes
  failed: ReadonlyMap<string, string>
  params: ReadonlyMap<string, Param>
  meta: (name: string) => ParamMeta | undefined
  /** what it is to be, else what the vehicle has */
  value(name: string): number | undefined
  set(values: readonly (readonly [name: string, value: number])[], locked?: boolean): void
  clear(): void
  /** asks of what more than doubles, then sends the changed ones, or those `only` has of them; the ones that were not written */
  write(isAmount?: (name: string) => boolean, only?: (name: string) => boolean): Promise<readonly string[]>
  /** forgets the changes and reads these from the vehicle */
  refresh(names: readonly string[]): Promise<void>
  busy: boolean
  state: ReturnType<typeof stateLine>
}
/** Reads them, eight at a time; how many did not come. One the vehicle doesn't have takes seconds to give up on. */
async function read(vehicle: string, names: readonly string[]): Promise<number> {
  const left = [...names]
  let missing = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let name = left.shift(); name !== undefined; name = left.shift()) await link.call('params.read', { vehicle, name }).catch(() => missing++)
  }))
  return missing
}

/** A page's changes, which wait for its Write button. TP TuningLayout.cs. */
export function useChanges(page?: TuningPage): Waiting {
  const vehicle = useSelectedKey()
  const params = useParams()
  const meta = useMeta()
  const [changes, setChanges] = useState(none)
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map())
  const [writing, setWriting] = useState(0)
  const [reading, setReading] = useState(false)
  const [missing, setMissing] = useState(0)
  const [written, setWritten] = useState(false)

  const value = useCallback((name: string) => changes.get(name) ?? params.get(name)?.value, [changes, params])
  const set: Waiting['set'] = (values, locked) => {
    setMissing(0)
    setWritten(false)
    setFailed((f) => new Map([...f].filter(([n]) => !values.some(([v]) => v === n))))
    setChanges((c) => values.reduce((all, [n, v]) => withChange(all, params, n, v, locked), c))
  }
  const clear = () => {
    setChanges(none)
    setFailed(new Map())
  }
  const write: Waiting['write'] = async (isAmount = () => false, only = () => true) => {
    const sent: Changes = new Map([...changes].filter(([n]) => only(n)))
    if (vehicle === undefined || writing > 0 || sent.size === 0) return []
    // all the questions before the first is sent: TP sends some and then asks
    for (const name of doubled(sent, params, isAmount)) {
      if (await confirm({ title: 'Large Value', text: `${name} has more than doubled the last input. Are you sure?`, action: 'Yes', cancel: 'No' })) continue
      setChanges((c) => new Map([...c].filter(([n]) => n !== name)))
      return []
    }
    const values = sortEnables(sent.keys()).map((name) => ({ name, value: sent.get(name)! }))
    setWriting(values.length)
    setFailed((f) => new Map([...f].filter(([n]) => !sent.has(n))))
    try {
      const results = await link.call('params.write', { vehicle, values })
      const ok = new Set(results.filter((r) => r.ok).map((r) => r.name))
      // one changed again meanwhile is still to be written
      setChanges((c) => new Map([...c].filter(([n, v]) => !(ok.has(n) && values.some((w) => w.name === n && w.value === v)))))
      const wrong = values.filter((v) => !ok.has(v.name)).map((v) => v.name)
      setFailed((f) => new Map([...f, ...wrong.map((name) => [name, results.find((r) => r.name === name)?.error ?? 'It was not sent'] as const)]))
      setWritten(ok.size === values.length)
      const behind = page ? values.filter((v) => ok.has(v.name)).flatMap((v) => broughtBy(v.name, v.value, page, params)) : []
      if (behind.length > 0) {
        setReading(true)
        await read(vehicle, behind)
      }
      return wrong
    } catch (e) {
      void showMessage('Error', e instanceof Error ? e.message : String(e))
      return []
    } finally {
      setWriting(0)
      setReading(false)
    }
  }
  const refresh: Waiting['refresh'] = async (names) => {
    if (vehicle === undefined || reading) return
    clear()
    setWritten(false)
    setReading(true)
    setMissing(await read(vehicle, names))
    setReading(false)
  }
  return {
    changes, failed, params, meta, value, set, clear, write, refresh, busy: reading || writing > 0,
    state: stateLine({ reading, writing, failed: failed.size, missing, changes: changes.size, written }),
  }
}
