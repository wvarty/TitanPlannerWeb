import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { LogGraphPreset, LogSeries, OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import type { MessageDoc } from '@tgcs/core/logs/docs.ts'
import type { LogEvent, LogMode, LogParam } from '@tgcs/core/logs/query.ts'
import { showError } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { lineId, lineItem, type Line } from './model.ts'
import type { LogPlaces } from './LogMap.tsx'

export type Opening = { state: 'none' } | { state: 'opening'; percent: number; text: string } | { state: 'failed'; error: string } | { state: 'open'; info: OpenLogInfo }
/** The log open in the services for as long as it is shown. */
export function useOpenLog(path: string | undefined): Opening {
  const [now, setNow] = useState<Opening>({ state: 'none' })
  useEffect(() => {
    if (path === undefined) return setNow({ state: 'none' })
    const stop = new AbortController()
    let id: string | undefined
    const close = () => void (id !== undefined && services.call('logs.close', { id }).catch(console.warn))
    setNow({ state: 'opening', percent: 0, text: 'Opening…' })
    services.call('logs.open', { path }, { signal: stop.signal, onProgress: (p) => !stop.signal.aborted && setNow({ state: 'opening', ...p }) }).then((info) => {
      id = info.id
      if (stop.signal.aborted) close()
      else setNow({ state: 'open', info })
    }, (e: unknown) => {
      if (!stop.signal.aborted) setNow({ state: 'failed', error: e instanceof Error ? e.message : String(e) })
    })
    return () => {
      stop.abort()
      close()
    }
  }, [path])
  return now
}

/** Something of a log that is asked for once, when `wanted`. */
export function useAsked<T>(id: string | undefined, wanted: boolean, ask: (id: string) => Promise<T>, none: T): T {
  const [got, setGot] = useState<{ id: string; value: T }>()
  const asked = useRef<string>(undefined)
  const latest = useRef(ask)
  useEffect(() => { latest.current = ask })
  useEffect(() => {
    if (id === undefined || !wanted || asked.current === id) return
    asked.current = id
    latest.current(id).then((value) => asked.current === id && setGot({ id, value }), (e: unknown) => console.warn('The log did not answer', e))
  }, [id, wanted])
  return got && got.id === id ? got.value : none
}
const noModes: LogMode[] = [], noEvents: LogEvent[] = [], noParams: LogParam[] = [], noPresets: LogGraphPreset[] = [], noDocs: ReadonlyMap<string, MessageDoc> = new Map()
export const useModes = (id: string | undefined): LogMode[] => useAsked(id, true, (id) => services.call('logs.modes', { id }), noModes)
export const useEvents = (id: string | undefined): LogEvent[] => useAsked(id, true, (id) => services.call('logs.events', { id }), noEvents)
export const useLogParams = (id: string | undefined): LogParam[] => useAsked(id, true, (id) => services.call('logs.params', { id }), noParams)
export const usePresets = (id: string | undefined): LogGraphPreset[] => useAsked(id, true, (id) => services.call('logs.presets', { id, all: false }), noPresets)
export const useDocs = (id: string | undefined): ReadonlyMap<string, MessageDoc> => useAsked(id, true, async (id) => new Map((await services.call('logs.docs', { id }))?.map((d) => [d.name, d])), noDocs)
export const usePlaces = (id: string | undefined, wanted: boolean): LogPlaces | undefined => useAsked<LogPlaces | undefined>(id, wanted, (id) => services.call('logs.map', { id, most: 10_000 }), undefined)

export interface Drawn { line: Line; series: LogSeries }
/**
 * The lines' points for what is in view. Those before stay until the new ones come, so a zoom is smooth however big the log is.
 * A line that can't be drawn is given to `onBad`.
 */
export function useSeries(id: string | undefined, lines: readonly Line[], view: readonly [number, number] | undefined, box: RefObject<HTMLElement | null>, onBad: (id: string, error: string) => void): { drawn: ReadonlyMap<string, LogSeries>; busy: number | undefined } {
  const [drawn, setDrawn] = useState<ReadonlyMap<string, LogSeries>>(new Map())
  const [busy, setBusy] = useState<number>()
  const bad = useRef(onBad)
  useEffect(() => { bad.current = onBad })
  const items = useMemo(() => JSON.stringify(lines.map((l) => [lineId(l), lineItem(l)])), [lines])
  const from = view?.[0], to = view?.[1]
  const was = useRef(items)
  useEffect(() => {
    const list = JSON.parse(items) as [string, ReturnType<typeof lineItem>][]
    if (id === undefined || list.length === 0) {
      setDrawn(new Map())
      setBusy(undefined)
      return
    }
    const stop = new AbortController()
    // the wheel asks for a hundred views a second; a new line is asked for at once
    const timer = setTimeout(() => {
      const late = setTimeout(() => setBusy(0), 250)
      services.call('logs.series', { id, items: list.map(([, i]) => i), ...(from === undefined || to === undefined ? {} : { from, to }), width: Math.max(200, box.current?.clientWidth ?? 1000) }, {
        signal: stop.signal, onProgress: (p) => setBusy((b) => (b === undefined ? b : p.percent)),
      }).then(({ series }) => {
        if (stop.signal.aborted) return
        const good = new Map<string, LogSeries>()
        list.forEach(([key], i) => {
          const s = series[i]!
          if (s.error === undefined) good.set(key, s)
          else bad.current(key, s.error)
        })
        setDrawn(good)
      }).catch((e: unknown) => {
        if (!stop.signal.aborted) void showError('Failed to graph item', e)
      }).finally(() => {
        clearTimeout(late)
        if (!stop.signal.aborted) setBusy(undefined)
      })
    }, was.current === items ? 50 : 0)
    was.current = items
    return () => {
      clearTimeout(timer)
      stop.abort()
      setBusy(undefined)
    }
  }, [id, items, from, to, box])
  return { drawn, busy }
}
