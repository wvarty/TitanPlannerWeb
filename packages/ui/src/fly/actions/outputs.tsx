import { useRef, useState, type ReactNode } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { Card, cx, NumberField, prompt, Select, useContextMenu } from '../../components/index.ts'
import { readSetting, useField, useSetting, writeSetting } from '../../stores/index.ts'
import { auxChoices } from './aux-functions.ts'
import { Do } from './cards.tsx'
import { auxStep, HIGH, keptPwm, LOW, PWM_MAX, relayStep, servoIsAt, servoPwm, servos, servoStep, TOGGLE_PAUSE, toggleOrder, type Position, type Step } from './output-steps.ts'
import { commandLong, report } from './run.ts'

interface For { v: VehicleInfo | undefined }
const positions = [['low', 'Low'], ['mid', 'Mid'], ['high', 'High']] as const

/** Sends steps one after the other, and stops at the first the vehicle does not take: what it last took is where the output is. */
function useSteps(v: VehicleInfo | undefined, title: string) {
  const [last, setLast] = useState<Position>()
  const busy = useRef(false)
  const run = async (...steps: Step[]) => {
    if (!v || busy.current) return
    busy.current = true
    try {
      for (const [i, s] of steps.entries()) {
        if (i > 0) await new Promise((r) => setTimeout(r, TOGGLE_PAUSE))
        if (!(await report(title, () => commandLong(v.key, s.command, s.params)))) break
        setLast(s.position)
      }
    } finally {
      busy.current = false
    }
  }
  return { last, setLast, run }
}

/** A name of the person's own for what an output works; TP keeps each under a key of its own. */
async function rename(key: string, usual: string): Promise<void> {
  const text = await prompt({ title: 'Description', label: 'Enter new Description', value: readSetting(key, '') || usual, action: 'Rename' })
  // an empty one is the usual name again, as it is when TP starts next
  if (text !== null) writeSetting(key, text.trim() === '' || text === usual ? null : text)
}
function Named({ setting, usual, tip, wide, children }: { setting: string; usual: string; tip: string; wide?: boolean; children?: ReactNode }) {
  const [name] = useSetting(setting, '')
  const menu = useContextMenu([{ label: 'Rename', onSelect: () => void rename(setting, usual) }])
  return <button type="button" className={cx('nm n s14 b el', (wide || name) && 'w')} data-tip={tip} onContextMenu={menu.onContextMenu} onDoubleClick={() => void rename(setting, usual)} onKeyDown={(e) => e.key === 'F2' && void rename(setting, usual)}>{name || children || usual}{menu.menu}</button>
}
function Press({ setting, usual, tip, on, disabled, onClick }: { setting?: string; usual: string; tip?: string; on: boolean; disabled: boolean; onClick(): void }) {
  const [name] = useSetting(setting ?? '', '')
  const menu = useContextMenu([{ label: 'Rename', onSelect: () => setting && void rename(setting, usual) }])
  return (
    <>
      <button type="button" className={cx(on && 'on')} aria-pressed={on} data-tip={tip} disabled={disabled} onClick={onClick} {...(setting ? { onContextMenu: menu.onContextMenu, onKeyDown: (e) => e.key === 'F2' && void rename(setting, usual) } : {})}>
        {(setting && name) || usual}
      </button>
      {menu.menu}
    </>
  )
}

export function Servos({ v }: For) {
  return (
    <Card style={{ gap: 6 }}>
      <div className="fx g8 outs-hd"><span className="ct grow">Servos</span><span className="cap pwm" style={{ width: 92, flex: 'none' }}>Low</span><span className="cap pwm" style={{ width: 92, flex: 'none' }}>High</span></div>
      {servos.map((n) => <Servo key={n} n={n} v={v} />)}
    </Card>
  )
}
function Servo({ n, v }: For & { n: number }) {
  const [lowText, setLow] = useSetting(`Servo${n}_low`, '')
  const [highText, setHigh] = useSetting(`Servo${n}_high`, '')
  const low = keptPwm(lowText, LOW), high = keptPwm(highText, HIGH)
  const output = useField(`ch${n}out`, 0)
  const { last, run } = useSteps(v, `Servo ${n}`)
  const step = (p: Position) => servoStep(n, p, low, high)
  return (
    <div className="outs-row" role="group" aria-label={`Servo ${n}`}>
      <Named setting={`Servo${n}_desc`} usual={`${n}`} tip={`The vehicle's output ${n}. Right-click to rename it.`} />
      <span className="pos">
        {positions.map(([p, usual]) => (
          <Press
            key={p} setting={`Servo${n}_${p}desc`} usual={usual} tip={`Sets it to ${servoPwm(p, low, high)} µs. Right-click to rename it.`} disabled={!v}
            on={v !== undefined && servoIsAt(p, low, high, output, last)} onClick={() => void run(step(p))}
          />
        ))}
      </span>
      <Do disabled={!v} tip="Low, high, and low again" run={() => run(...toggleOrder.map(step))}>Toggle</Do>
      <span className="grow" />
      <NumberField className="pwm" onCard value={low} onChange={(x) => setLow(String(x))} unit="µs" min={0} max={PWM_MAX} step={10} decimals={0} width={92} style={{ height: 28, flex: 'none' }} aria-label={`Servo ${n} low`} />
      <NumberField className="pwm" onCard value={high} onChange={(x) => setHigh(String(x))} unit="µs" min={0} max={PWM_MAX} step={10} decimals={0} width={92} style={{ height: 28, flex: 'none' }} aria-label={`Servo ${n} high`} />
    </div>
  )
}

export function Relays({ v, relays }: For & { relays: readonly number[] }) {
  return (
    <Card style={{ gap: 6 }}>
      <div className="fx outs-hd"><span className="ct grow">Relays</span></div>
      {relays.map((i) => <Relay key={i} i={i} v={v} />)}
      {relays.length === 0 && <span className="t3">No relays are set up on this vehicle</span>}
    </Card>
  )
}
function Relay({ i, v }: For & { i: number }) {
  const { last, run } = useSteps(v, `Relay ${i + 1}`)
  return (
    <div className="outs-row" role="group" aria-label={`Relay ${i + 1}`}>
      <Named setting={`Relay${i}_desc`} usual={`${i + 1}`} tip={`The vehicle's relay ${i + 1}. Right-click to rename it.`} />
      <span className="pos">
        {(['low', 'high'] as const).map((p) => (
          <Press key={p} setting={`Relay${i}_${p}desc`} usual={p === 'low' ? 'Low' : 'High'} tip="Right-click to rename it" disabled={!v} on={v !== undefined && last === p} onClick={() => void run(relayStep(i, p))} />
        ))}
      </span>
      <span className="grow" />
      <Do disabled={!v} tip="Low, high, and low again" run={() => run(...toggleOrder.map((p) => relayStep(i, p)))}>Toggle</Do>
    </div>
  )
}

export function Aux({ v }: For) {
  return (
    <Card style={{ gap: 6 }}>
      <div className="fx outs-hd"><span className="ct grow">Aux Functions</span></div>
      {[0, 1, 2, 3].map((i) => <AuxRow key={i} i={i} v={v} />)}
    </Card>
  )
}
function AuxRow({ i, v }: For & { i: number }) {
  const [fn, setFn] = useSetting(`Aux${i}_desc`, 0)
  const { last, setLast, run } = useSteps(v, 'Aux Function')
  const choices = auxChoices(v?.firmware ?? '', fn)
  return (
    <div className="outs-row" role="group" aria-label={`Aux function ${i + 1}`}>
      <span className={cx('grow aux-fn', fn === 0 && 'off')} data-tip="What a switch of the transmitter would do, to do from here">
        <Select label={`Aux function ${i + 1}`} width="100%" value={fn} options={choices} onChange={(n) => {
          setFn(n)
          setLast(undefined)
        }} />
      </span>
      <span className="pos slim">
        {positions.map(([p, name]) => <Press key={p} usual={name} disabled={!v || fn === 0} on={v !== undefined && last === p} onClick={() => void run(auxStep(fn, p))} />)}
      </span>
    </div>
  )
}
