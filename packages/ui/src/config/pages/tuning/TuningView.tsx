import './tuning.css'
import { useRef, useState, type ReactNode } from 'react'
import { newIn47 } from '@tpn/core/tuning/changes47.ts'
import { kindOf, limitsOf, lockedTo, shownCards, startsLocked, unitOf, type ShownRow } from '@tpn/core/tuning/changes.ts'
import { COPTER, PLANE, ROVER, type TuningPage } from '@tpn/core/tuning/pages.ts'
import { Card, Checkbox, cx, formatNumber, KeyValue, LinkButton, Slider, Tag } from '../../../components/index.ts'
import { useSelectedKey, useSelectedVehicle, useParams } from '../../../stores/index.ts'
import { Foot, RowInput } from './controls.tsx'
import { LivePlot, plotFor } from './LivePlot.tsx'
import { useChanges, type Waiting } from './use-changes.ts'

const trim = (x: number) => Number(x.toPrecision(7))

/** What is picked: what it is, what the vehicle has, and how the vehicle follows while it is tuned. */
function Side({ shown, card, waiting: w, locked }: { shown: ShownRow; card: string; waiting: Waiting; locked: boolean }) {
  const { param, row, scale } = shown
  const meta = w.meta(param.name), kind = kindOf(shown, meta).kind, value = w.value(param.name) ?? 0
  const { min, max, step } = limitsOf(shown, meta), unit = unitOf(shown, meta)
  const set = (v: number) => w.set([[param.name, v]], locked)
  const say = (v: number) => {
    const k = kindOf(shown, meta)
    return k.kind === 'options' ? k.all.find((c) => c.value === Math.round(v))?.name ?? `${v}` : `${formatNumber(trim(v / scale))}${unit ? ` ${unit}` : ''}`
  }
  const plot = plotFor(param.name), other = locked ? lockedTo(param.name) : undefined
  return (
    <aside className="tn-side" aria-label={param.name}>
      <span className="id t2">{param.name}</span>
      <h2 className="h2">{meta?.humanName || `${card}: ${row.label}`}</h2>
      {meta?.description && <p className="t2 sel-text">{meta.description}</p>}
      <RowInput shown={shown} waiting={w} locked={locked} label={`${param.name} value`} big />
      {kind === 'number' && min !== undefined && max !== undefined && (
        <div className="col g4">
          <Slider label={`${param.name} slider`} value={value / scale} min={Math.min(min, value / scale)} max={Math.max(max, value / scale)} step={step} onChange={(v) => set(trim(v * scale))} />
          <div className="fx s12 t2" style={{ justifyContent: 'space-between' }}><span>{min}</span><span>{max}</span></div>
        </div>
      )}
      <div className="col">
        <KeyValue name="On the vehicle">{say(param.value)}</KeyValue>
        {param.defaultValue !== undefined && <KeyValue name="Default">{say(param.defaultValue)}</KeyValue>}
        <KeyValue name="Takes effect">{meta?.rebootRequired ? 'After a restart' : 'Straight away'}</KeyValue>
        {other !== undefined && w.params.has(other) && <KeyValue name="Goes with">{other}</KeyValue>}
      </div>
      <div className="fx g12">
        {w.changes.has(param.name) && <LinkButton onClick={() => set(param.value)}>Back to {say(param.value)}</LinkButton>}
        {param.defaultValue !== undefined && Math.fround(param.defaultValue) !== Math.fround(value) && <LinkButton onClick={() => set(param.defaultValue!)}>Use default</LinkButton>}
      </div>
      {w.failed.has(param.name) && <p className="rd" role="alert">Not written: {w.failed.get(param.name)}</p>}
      {plot && <LivePlot key={plot.title} {...plot} />}
    </aside>
  )
}

export interface TuningViewProps {
  title: string
  page: TuningPage
  /** said in place of the cards */
  none?: string | undefined
  /** beside FLY's map there is no room for a heading */
  compact?: boolean
  /** more buttons in the bar */
  buttons?: ReactNode
  /** under a card's rows, by its title */
  under?: (card: string, waiting: Waiting) => ReactNode
}
function Tuning({ title, page, none, compact, buttons, under }: TuningViewProps) {
  const w = useChanges(page)
  const version = useSelectedVehicle()?.versionString ?? ''
  const [lock, setLock] = useState<boolean>()
  const [picked, setPicked] = useState<string>()
  const main = useRef<HTMLDivElement>(null)
  const cards = none === undefined ? shownCards(page, w.params) : []
  const locked = lock ?? startsLocked(page, w.params)
  const rows = cards.flatMap((c) => c.rows.map((shown) => ({ shown, card: c.card.title })))
  const now = rows.find((r) => r.shown.param.name === picked) ?? rows[0]
  const amount = (name: string) => rows.some(({ shown }) => shown.param.name === name && kindOf(shown, w.meta(name)).kind === 'number')
  return (
    <div className={cx('tn', compact && 'compact')}>
      <div className="tn-main">
        <div className="tn-body" ref={main}>
          <div className="fx g12 tn-top">
            <h1 className={compact ? 'h2 grow' : 'h1 grow'}>{title}</h1>
            {page.lock && cards.length > 0 && <Checkbox checked={locked} onChange={setLock}>Lock pitch and roll</Checkbox>}
          </div>
          {none !== undefined ? <p className="t2">{none}</p> : cards.length === 0 && <p className="t2">This vehicle has none of these settings.</p>}
          <div className={cx('tn-cards', page.id === 'copter' && 'rows')}>
            {cards.map(({ card, rows: shownRows }) => (
              <Card key={card.title} aria-label={card.title} title={<span className="fx g8">{card.title}{locked && card.axis === 'roll' && <Tag tone="accent">Locked to pitch</Tag>}</span>}>
                {shownRows.map((shown) => {
                  const { name } = shown.param, kind = kindOf(shown, w.meta(name)).kind
                  return (
                    <div key={shown.row.label} className={cx('tn-row', now?.shown.param.name === name && 'on', w.failed.has(name) && 'failed')} onClick={() => setPicked(name)} onFocus={() => setPicked(name)}>
                      <span className="grow el" data-tip={[name, w.meta(name)?.description].filter(Boolean).join('\n')}>{shown.row.label}</span>
                      <span className={cx('tn-in', kind)}><RowInput shown={shown} waiting={w} locked={locked} label={`${card.title} ${shown.row.label}`} /></span>
                    </div>
                  )
                })}
                {under?.(card.title, w)}
              </Card>
            ))}
          </div>
        </div>
        {cards.length > 0 && (
          <Foot waiting={w} onWrite={() => void w.write(amount)} onRefresh={() => void w.refresh(rows.map((r) => r.shown.param.name))} note={now && picked ? newIn47(now.shown.param.name, version) : undefined}>{buttons}</Foot>
        )}
      </div>
      {!compact && now && <Side shown={now.shown} card={now.card} waiting={w} locked={locked} />}
    </div>
  )
}
/** Another vehicle starts afresh: one's changes are never written to the other. */
export const TuningView = (props: TuningViewProps) => <Tuning key={`${useSelectedKey()} ${props.page.id}`} {...props} />

/** Whether a vehicle has a copter's settings. TP ConfigArducopter.cs Activate. */
const hovers = (firmware: string | undefined, params: ReadonlyMap<string, { value: number }>) => firmware === 'ArduCopter2' || (params.get('Q_ENABLE')?.value ?? 0) !== 0
export function PlaneTuning() {
  return <TuningView title="Basic Tuning" page={PLANE} none={useSelectedVehicle()?.firmware === 'ArduPlane' ? undefined : "These settings are a plane's."} />
}
export function CopterTuning() {
  const firmware = useSelectedVehicle()?.firmware
  const none = hovers(firmware, useParams()) ? undefined : "These settings are a copter's, or a plane's that can hover."
  return <TuningView title={firmware === 'ArduPlane' ? 'QP Extended Tuning' : 'Extended Tuning'} page={COPTER} none={none} />
}
export function RoverTuning() {
  return <TuningView title="Basic Tuning" page={ROVER} none={useSelectedVehicle()?.firmware === 'ArduRover' ? undefined : "These settings are a rover's."} />
}
/** FLY's tab: the page for the vehicle, a copter's for any other. TP FlightData.cs TabShown. */
export function FlyTuning() {
  const firmware = useSelectedVehicle()?.firmware, params = useParams()
  if (params.size === 0) return <p className="t2" style={{ padding: 12 }}>Connect to the vehicle to tune it.</p>
  if (firmware === 'ArduPlane') return <TuningView compact title="Basic Tuning" page={PLANE} />
  if (firmware === 'ArduRover') return <TuningView compact title="Basic Tuning" page={ROVER} />
  return <TuningView compact title="Extended Tuning" page={COPTER} none={hovers(firmware, params) ? undefined : "These settings are a copter's, or a plane's that can hover."} />
}
