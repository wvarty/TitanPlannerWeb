/** What the Mandatory Hardware pages are made of. */
import './mandatory.css'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { CommandResult } from '@tgcs/core/api/link.ts'
import type { Write } from '@tgcs/core/setup/types.ts'
import { Button, Card, cx, Icon, showError, showMessage } from '../../../components/index.ts'
import { ParamBits, ParamCheck, ParamControl, ParamNumber, ParamSelect, useMeta, writeParam, type ParamNumberProps } from '../../../params/index.ts'
import { desktop, link, useField, useParams, useSelectedKey, useSelectedVehicle, useVehicles } from '../../../stores/index.ts'

export function SetupPage({ title, warning, actions, children }: { title: string; warning?: string | undefined; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="sp">
      <header className="sh"><h2 className="h1">{title}</h2>{actions}{warning && <span className="warning"><Icon name="warn" size={15} className="yl" />{warning}</span>}</header>
      {children}
    </div>
  )
}
/** A name and what sets it. */
export function Setting({ name, hint, indent, children }: { name: ReactNode; hint?: ReactNode; indent?: boolean; children?: ReactNode }) {
  return <div className={cx('st', indent && 'in')}><span className="nm">{name}</span><span className="ctl">{children}</span>{hint && <span className="hint">{hint}</span>}</div>
}
export type RowProps = Omit<ParamNumberProps, 'name'> & { title: ReactNode; of: string | readonly string[]; indent?: boolean; hint?: ReactNode; tick?: boolean }
/** The setting of a parameter, there only where the vehicle has it. */
export function ParamRow({ title, of, indent, hint, tick, ...rest }: RowProps) {
  const params = useParams(), meta = useMeta()
  const names = typeof of === 'string' ? [of] : of
  const name = names.find((n) => params.has(n))
  if (!name) return null
  const m = meta(name), label = rest.label ?? (typeof title === 'string' ? `${title} (${name})` : name)
  const common = { ...rest, name, label }
  if (tick) return <div className={cx('st', indent && 'in')}><span className="nm"><ParamCheck name={name}>{title}</ParamCheck></span>{hint && <span className="hint">{hint}</span>}</div>
  if (m?.bitmask) return <div className={cx('col g6', indent && 'in')}><span>{title}</span><ParamBits name={name} columns={2} /></div>
  return <Setting name={title} hint={hint} indent={indent ?? false}>{m?.values ? <ParamSelect name={name} label={label} width={rest.width ?? 220} /> : rest.unit !== undefined || rest.min !== undefined || rest.decimals !== undefined ? <ParamNumber {...common} /> : <ParamControl name={name} label={label} />}</Setting>
}
export function Table({ label, columns, heads, least, children }: { label: string; /** grid-template-columns */ columns: string; heads: readonly ReactNode[]; least?: number; children: ReactNode }) {
  return (
    <div className="tb gt" role="table" aria-label={label} style={{ '--cols': columns, '--least': `${least ?? 0}px` } as CSSProperties}>
      <div role="row" className="th">{heads.map((h, i) => <span role="columnheader" key={i}>{h}</span>)}</div>
      {children}
    </div>
  )
}
export function Tr({ cells, now, off, label }: { cells: readonly ReactNode[]; now?: boolean; off?: boolean; label?: string }) {
  return <div role="row" className={cx(now && 'now', off && 'off')} aria-label={label} aria-current={now || undefined}>{cells.map((c, i) => <span role="cell" key={i}>{c}</span>)}</div>
}
/** Where a pulse is in its range. */
export function PulseBar({ value, label, marks = [], bad = [], min = 800, max = 2200, flipped }: { value: number; label: string; marks?: readonly number[]; bad?: readonly number[]; min?: number; max?: number; flipped?: boolean }) {
  const at = (v: number) => { const f = Math.max(0, Math.min(1, (v - min) / (max - min))); return `${100 * (flipped ? 1 - f : f)}%` }
  const there = value > min && value < max
  return (
    <span className="pb" role="meter" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={there ? value : undefined} aria-valuetext={there ? `${value}` : 'No signal'}>
      {there && <i style={{ width: at(value) }} />}
      {marks.filter((m) => m > 0).map((m, i) => <b key={i} style={{ left: at(m) }} />)}
      {bad.filter((m) => m > 0).map((m, i) => <b key={`b${i}`} className="bad" style={{ left: at(m) }} />)}
    </span>
  )
}
export function Said({ tone, children }: { tone?: 'good' | 'caution' | 'bad' | undefined; children: ReactNode }) {
  return children ? <p role="status" className={cx('said', tone === 'good' ? 'gn' : tone === 'caution' ? 'yl' : tone === 'bad' ? 'rd' : 't2')}>{children}</p> : null
}
export const About = ({ children }: { children: ReactNode }) => <p className="about">{children}</p>
export const openUrl = (url: string): void => void desktop.call('shell.openExternal', { url }).catch((e: unknown) => showError('Error', e))
export const LinkTo = ({ href, children }: { href: string; children: ReactNode }) => <Button icon="pop" onClick={() => openUrl(href)}>{children}</Button>

export const useArmed = (): boolean => useField('armed', false)
export const isRover = (firmware: string | undefined): boolean => firmware === 'ArduRover'
export const isPlaneFirmware = (firmware: string | undefined): boolean => firmware === 'ArduPlane' || firmware === 'Ateryx'
export const useFirmware = (): string => useSelectedVehicle()?.firmware ?? ''
/** What one of a parameter's options is called. */
export function useOptionName(): (param: string, value: number) => string | undefined {
  const meta = useMeta()
  return (param, value) => meta(param)?.values?.all.find((c) => c.value === Math.round(value))?.name
}
/** Writes one after another, to one vehicle; stops at the first it doesn't take. After a question, `vehicle` is the one that was asked about. */
export async function writeAll(writes: readonly Write[], vehicle = useVehicles.getState().selected): Promise<boolean> {
  if (vehicle === undefined) return false
  for (const { name, value } of writes) if (!(await writeParam(name, value, { vehicle }))) return false
  return true
}
/** Why a command wasn't done, in words. */
export const refusal = (r: CommandResult): string | undefined => r.outcome === 'accepted' ? undefined : r.outcome === 'timeout' || r.outcome === 'sent' ? "The vehicle didn't answer. Check the connection, then try again." : `The autopilot refused: ${r.text}`
export async function reboot(vehicle: string): Promise<boolean> {
  try {
    const r = await link.call('vehicle.reboot', { vehicle, bootloader: false })
    if (r.outcome === 'accepted') return true
    await showMessage('Reboot', refusal(r) ?? '')
  } catch (e) { await showError('Reboot', e) }
  return false
}
/** For what is only taken as the autopilot starts. */
export function RebootCard({ title = 'Reboot', children, before }: { title?: string; children: ReactNode; before?: () => void }) {
  const key = useSelectedKey(), armed = useArmed()
  const [state, setState] = useState<'' | 'busy' | 'done'>('')
  return (
    <Card title={title}>
      <About>{children}</About>
      <div className="fx g10 wrap">
        <Button disabled={armed || !key} busy={state === 'busy'} tip={armed ? 'Disarm the vehicle first' : undefined} onClick={() => {
          setState('busy')
          void reboot(key!).then((ok) => { setState(ok ? 'done' : ''); if (ok) before?.() })
        }}>Reboot</Button>
        {state === 'done' && <Said>The vehicle is rebooting.</Said>}
      </div>
    </Card>
  )
}
/** Again every so many ms, for what goes by the clock. */
export function useNow(every: number, on = true): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [every, on])
  return now
}
/** The pulses of channels 1 to 16, or of outputs 1 to 32, as the vehicle last told. */
export function usePulses(way: 'in' | 'out', count: number): number[] {
  const all: number[] = []
  // a fixed count for a page: the hooks' order is the same each time
  for (let i = 1; i <= count; i++) all.push(useField(`ch${i}${way}`, 0))
  return all
}
