import './transponder.css'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Button, Checkbox, cx, EmptyState, Field, showError, showMessage } from '../../components/index.ts'
import { link, useField, useSelectedKey } from '../../stores/index.ts'
import { flightIdText, isFlightId, nacpText, nicText, parseSquawk, presetOf, presets, sameModes, squawkText, stepSquawk, type Modes, type Preset } from './model.ts'

/** Vehicles whose transponder has been heard, so that it can be told lost from never there. */
const useHeard = create<{ keys: ReadonlySet<string> }>(() => ({ keys: new Set() }))
interface Asked extends Modes { squawk: number; flightId: string }
const useFlag = (name: string) => useField<boolean>(`xpdr_${name}`, false)
const SLOW = 4000

/** The Transponder tab, for a uAvionix transponder. TP GCSViews/FlightData.cs. */
export default function Transponder() {
  const vehicle = useSelectedKey()
  return vehicle === undefined ? <EmptyState icon="radio" title="No vehicle" >Connect to a vehicle with a transponder.</EmptyState> : <Panel key={vehicle} vehicle={vehicle} />
}
function Panel({ vehicle }: { vehicle: string }) {
  const coming = useFlag('status_pending'), offline = useFlag('status_unavail') && coming
  const heard = useHeard((s) => s.keys.has(vehicle))
  const now: Asked = {
    modeA: useFlag('mode_A_enabled'), modeC: useFlag('mode_C_enabled'), modeS: useFlag('mode_S_enabled'), es1090: useFlag('es1090_tx_enabled'),
    squawk: useField('xpdr_mode_A_squawk_code', 0), flightId: flightIdText(useField<unknown>('xpdr_flight_id', '')),
  }
  const ident = useFlag('ident_active'), nic = useField('xpdr_nic', 0), nacp = useField('xpdr_nacp', 0), temperature = useField('xpdr_board_temperature', 0)
  const ground = !useFlag('airborne_status')
  const faults: [string, boolean][] = [
    ['Maintenance required', useFlag('maint_req')], ['Transmit system failed', useFlag('adsb_tx_sys_fail')], ['GPS unavailable', useFlag('gps_unavail')], ['GPS has no fix', useFlag('gps_no_fix')], ['Status unavailable', offline],
  ]
  const [asked, setAsked] = useState<{ what: Asked; at: number }>()
  const [connecting, setConnecting] = useState(false)
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (coming) useHeard.setState((s) => (s.keys.has(vehicle) ? s : { keys: new Set([...s.keys, vehicle]) }))
  }, [coming, vehicle])
  const taken = asked && sameModes(asked.what, now) && asked.what.squawk === now.squawk && asked.what.flightId.trimEnd() === now.flightId
  useEffect(() => {
    if (taken) setAsked(undefined)
  }, [taken])
  useEffect(() => {
    setLate(false)
    if (!asked) return
    const timer = setTimeout(() => setLate(true), SLOW)
    return () => clearTimeout(timer)
  }, [asked])

  const able = coming && !offline
  // one press after another, before the first is in its status: both hold
  const wanted = asked?.what ?? now
  const send = (change: Partial<Asked>, identify = false) => {
    const { modeA, modeC, modeS, es1090, squawk, flightId } = { ...wanted, ...change }
    const what = { modeA, modeC, modeS, es1090, squawk, flightId }
    setAsked({ what, at: Date.now() })
    link.call('transponder.control', { vehicle, ...what, ident: identify }).catch((e: unknown) => {
      setAsked(undefined)
      void showError('Transponder', e)
    })
  }
  const connect = async () => {
    setConnecting(true)
    try {
      const { answer, seen } = await link.call('transponder.connect', { vehicle })
      if (answer.outcome === 'timeout') await showMessage('Transponder', 'Timeout.')
      else if (!seen) await showMessage('Transponder', answer.outcome === 'rejected' ? `The vehicle refused: ${answer.text}` : 'Timeout: Status message not received.')
    } catch (e) {
      await showError('Transponder', e)
    } finally {
      setConnecting(false)
    }
  }
  const preset = presetOf(wanted), shown = presetOf(now)
  return (
    <div className="xpdr scroll grow col g6">
      <div className="fx g8">
        <Button size="small" busy={connecting} disabled={coming} variant={coming ? 'default' : 'primary'} onClick={() => void connect()}>
          {offline ? 'Transponder Offline' : coming ? 'Transponder Connected!' : heard ? 'Transponder Status Lost' : 'Connect to Transponder'}
        </Button>
        {!coming && <span className="t2 s12">{heard ? 'Its status stopped coming. Press to ask for it again.' : 'Asks the vehicle for the transponder’s status every second.'}</span>}
      </div>
      <div className="xpdr-two">
        <section className="card col g10" aria-label="Transponder">
          <span className="h3">Transponder</span>
          <div className="fx g6 wrap">
            {(Object.keys(presets) as Preset[]).map((p) => (
              <Button key={p} size="small" variant={able && preset === p ? 'primary' : 'default'} aria-pressed={preset === p} disabled={!able} tip={{ STBY: 'Standby: answers nothing', ON: 'Modes A and S, and ADS-B, without altitude', ALT: 'Modes A, C and S, and ADS-B' }[p]} onClick={() => send(presets[p])}>{p}</Button>
            ))}
            <span className="grow" />
            <Button size="small" variant={ident && coming ? 'accent' : 'default'} disabled={!able} tip="Identify: marks it on the controller's screen for a moment" onClick={() => send({}, true)}>IDENT</Button>
          </div>
          <Commit label="Squawk" value={squawkText(wanted.squawk)} disabled={!able} bad={(t) => (parseSquawk(t) === undefined ? 'Four digits, 0 to 7' : undefined)} max={4} onCommit={(t) => send({ squawk: parseSquawk(t)! })} onStep={(t, by) => squawkText(stepSquawk(parseSquawk(t) ?? wanted.squawk, by))} />
          <Commit label="Flight ID" value={wanted.flightId.trimEnd()} disabled={!able} bad={(t) => (isFlightId(t) ? undefined : 'Up to 8 plain letters and digits')} max={8} onCommit={(t) => send({ flightId: t })} />
          <div className="fx g12 wrap">
            {([['modeA', 'Mode A'], ['modeC', 'Mode C'], ['modeS', 'Mode S'], ['es1090', '1090ES ADS-B OUT']] as const).map(([k, name]) => (
              <Checkbox key={k} small disabled={!able} checked={wanted[k]} onChange={(on) => send({ [k]: on })}>{name}</Checkbox>
            ))}
          </div>
          {asked && <span role="status" className={cx('s12', late ? 'yl' : 't2')}>{late ? 'The transponder has not taken this: its status still says otherwise.' : 'Sent. Waiting for its status.'}</span>}
        </section>
        <section className={cx('card col g10', !coming && 'stale')} aria-label="Now">
          <span className="h3">Now</span>
          <div className="fx g20">
            <div className="col"><span className={cx('xpdr-big', coming && shown !== 'STBY' && 'gn')}>{coming ? shown ?? 'MIXED' : '–'}</span><span className="cap">Mode</span></div>
            <div className="col"><span className="xpdr-big">{coming ? squawkText(now.squawk) : '–'}</span><span className="cap">Squawk</span></div>
          </div>
          <Line name="NIC">{coming && nicText(nic)}</Line>
          <Line name="NACp">{coming && nacpText(nacp)}</Line>
          <Line name="Board temperature">{coming && `${temperature} °C`}</Line>
          <Line name="On ground">{coming && (ground ? 'Yes' : 'No')}</Line>
        </section>
      </div>
      <section className="card col g8" aria-label="Faults">
        <span className="h3">Faults</span>
        <div className="fx g6 wrap">{faults.map(([name, on]) => <span key={name} className={cx('xpdr-fault', coming && on && 'on')}>{name}</span>)}</div>
      </section>
      {coming && !faults.some(([, on]) => on) && <span className="t2 s12">No faults. A fault lights its name.</span>}
    </div>
  )
}
const Line = ({ name, children }: { name: string; children: string | false }) => <div className="fx"><span className="t2 grow">{name}</span><span className="n s14">{children || '–'}</span></div>

/** Text that is sent on Enter or on leaving it, not with every key. */
function Commit({ label, value, disabled, bad, max, onCommit, onStep }: { label: string; value: string; disabled: boolean; bad(t: string): string | undefined; max: number; onCommit(t: string): void; onStep?: (t: string, by: number) => string }) {
  const [draft, setDraft] = useState<string>()
  const leaving = useRef(false)
  const text = draft ?? value, error = draft === undefined ? undefined : bad(draft)
  const commit = () => {
    if (leaving.current) leaving.current = false
    else if (draft !== undefined && !error && draft !== value) onCommit(draft)
    if (!error) setDraft(undefined)
  }
  return (
    <label className="fx g8">
      <span className="t2 grow">{label}</span>
      <Field
        onCard width={112} value={text} disabled={disabled} error={error} maxLength={max} onChange={setDraft} onBlur={commit} aria-label={label}
        onKeyDown={(e) => {
          const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') {
            leaving.current = true
            setDraft(undefined)
            e.currentTarget.blur()
          } else if (by && onStep) setDraft(onStep(text, by))
          else return
          e.preventDefault()
        }}
      />
    </label>
  )
}
