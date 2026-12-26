/** What the optional hardware's pages share. TP ConfigurationView/PageParams.cs and its cells. */
import './optional.css'
import { useEffect, useState, type ReactNode } from 'react'
import type { Param } from '@tgcs/core/params/param.ts'
import { Card, Checkbox, confirm, Select, showError, type Option } from '../../../components/index.ts'
import { ParamNumber, ParamSelect, useMeta, writeParam } from '../../../params/index.ts'
import { link, useField, useParams, useSelectedKey, useVehicles } from '../../../stores/index.ts'
import { RebootCard, Setting, writeAll } from '../mandatory/parts.tsx'
import { giveWrites, nameOf, numberOf, slotText, which, whole, type Slots } from './slots.ts'

export const useWhole = (name: string | undefined): number => whole(useParams(), name)

/** A large number with what it is below it. */
export const Reading = ({ name, children, unit }: { name: string; children: ReactNode; unit?: string | undefined }) => (
  <div className="reading" role="group" aria-label={name}><b>{children}</b>{unit && <small>{unit}</small>}<span>{name}</span></div>
)
export const Readings = ({ children }: { children: ReactNode }) => <div className="readings">{children}</div>
export const Missing = ({ children }: { children: ReactNode }) => <Card><p className="about">{children}</p></Card>

/** Whether a sensor is there and works, as SYS_STATUS has it. */
export function useSensorState(sensor: string): string {
  const none: Record<string, unknown> = nothing
  const present = useField('sensors_present', none), health = useField('sensors_health', none)
  return !present[sensor] ? '–' : health[sensor] ? 'Works' : 'No data'
}
const nothing = {}

/** The values the vehicle started with, as far as these pages have seen. */
const started = new Map<string, Map<string, number>>()
useVehicles.subscribe((s) => started.forEach((_, key) => key in s.vehicles || started.delete(key)))
/**
 * Says so once something was changed that is only taken as the autopilot starts: those of `names` whose documentation
 * says that, and `always` whatever it says.
 */
export function NeedsReboot({ names, always = [], children }: { names: (name: string) => boolean; always?: readonly string[]; children: ReactNode }) {
  const key = useSelectedKey() ?? '', params = useParams(), meta = useMeta()
  const [, again] = useState(0)
  const mine = [...params.values()].filter((p) => names(p.name) || always.includes(p.name))
  const was = started.get(key)
  useEffect(() => {
    if (!key) return
    const known = started.get(key) ?? new Map<string, number>()
    started.set(key, known)
    for (const p of mine) if (!known.has(p.name)) known.set(p.name, p.value)
  })
  if (!was || !mine.some((p) => was.has(p.name) && was.get(p.name) !== p.value && (always.includes(p.name) || meta(p.name)?.rebootRequired))) return null
  return <RebootCard title="Reboot to use the changes" before={() => { started.delete(key); again((n) => n + 1) }}>{children}</RebootCard>
}

/**
 * ArduPilot leaves out the settings of what is turned off. Once it is on they are asked for by name; some only exist after
 * a restart. TP PageParams.ReadHidden, ConfigMount.ReadHidden.
 */
export function useHidden(on: boolean, names: readonly string[]): 'reading' | 'restart' | undefined {
  const key = useSelectedKey(), params = useParams(), missing = on && !names.some((n) => params.has(n))
  const [asked, setAsked] = useState<{ of: string; done: boolean }>()
  const of = `${key} ${names[0]}`
  const list = names.join()
  useEffect(() => {
    if (!missing || !key) return setAsked(undefined)
    let left = false
    setAsked({ of, done: false })
    link.call('params.readNames', { vehicle: key, names: list.split(',') }).catch((e: unknown) => showError('Reading the settings', e)).finally(() => left || setAsked({ of, done: true }))
    return () => void (left = true)
  }, [missing, key, of, list])
  return !missing || asked?.of !== of ? undefined : asked.done ? 'restart' : 'reading'
}
export const hiddenText = (h: 'reading' | 'restart' | undefined): string | undefined =>
  h === 'reading' ? 'Reading its settings from the vehicle…' : h === 'restart' ? 'Its settings come once the vehicle has restarted and is connected again.' : undefined

/** One of a parameter's options; `words` name them where they are clearer, or where the vehicle's documentation is missing. */
export function Choose({ title, of, words, width = 220, hint, indent, onWritten }: { title: ReactNode; of: string | readonly string[]; words?: readonly Option<number>[]; width?: number; hint?: ReactNode; indent?: boolean; onWritten?: (value: number) => void }) {
  const params = useParams(), meta = useMeta(), name = nameOf(params, ...(typeof of === 'string' ? [of] : of))
  if (!name) return null
  const label = typeof title === 'string' ? `${title} (${name})` : name, more = onWritten && { onWritten }
  return (
    <Setting name={title} hint={hint} indent={indent ?? false}>
      {words || meta(name)?.values ? <ParamSelect name={name} label={label} width={width} {...more} {...(words && { options: words })} /> : <ParamNumber name={name} label={label} step={1} {...more} />}
    </Setting>
  )
}
export const worded = (...words: readonly string[]): Option<number>[] => words.map((label, value) => ({ value, label }))

/** Which output, channel or relay has a function. Another's is taken only after asking. */
export function SlotPick({ title, label, page, slots, what, what2 = 'this', width = 200, free = () => false, hide = () => false, useOf }: {
  title: string; label: string; page: string; slots: Slots; what: number
  /** "Use it for ... instead?" */
  what2?: string
  width?: number
  /** a function that is as good as none */
  free?: (now: number) => boolean
  hide?: (name: string) => boolean
  useOf?: (name: string) => string | undefined
}) {
  const vehicle = useSelectedKey(), params = useParams(), meta = useMeta()
  if (slots.names.length === 0) return null
  const now = which(params, slots, what) ?? ''
  const use = (name: string): string | undefined => {
    const v = whole(params, name)
    return useOf?.(name) ?? (v === 0 ? undefined : (meta(name) ?? meta(slots.names[0]!))?.values?.all.find((c) => c.value === v)?.name ?? `${v}`)
  }
  const give = async (to: string) => {
    if (to === now) return
    const taken = to && !free(whole(params, to)) ? use(to) : undefined
    if (taken && !(await confirm({ title: page, text: `${slotText(slots, to)} is set to ${taken}. Use it for ${what2} instead?`, action: 'Use It' }))) return
    await writeAll(giveWrites(params, slots, to || undefined, what), vehicle)
  }
  return (
    <Setting name={title}>
      <Select label={label} value={now} width={width} onChange={(v: string) => void give(v)} options={[{ value: '', label: 'None' }, ...slots.names.filter((n) => n === now || !hide(n)).map((n) => ({ value: n, label: slotText(slots, n), ...(n !== now && { hint: use(n) }) }))]} />
    </Setting>
  )
}
/** A tick for an output's or a channel's direction: SERVOn_REVERSED is 1 and 0, the older RCn_REV -1 and 1. */
export function Reversed({ title, name }: { title: string; name: string | undefined }) {
  const params = useParams()
  if (!name) return null
  const older = /_REV$/.test(name), on = whole(params, name) === (older ? -1 : 1)
  return <Setting name={title}><Checkbox label={`${title} (${name})`} checked={on} onChange={(v) => void writeParam(name, v ? (older ? -1 : 1) : older ? 1 : 0)} /></Setting>
}
export const has = (params: ReadonlyMap<string, Param>, ...names: string[]): boolean => names.some((n) => params.has(n))
export { numberOf }
