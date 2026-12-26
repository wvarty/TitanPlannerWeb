/** TP ConfigAccelerometerCalibration.cs. */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { positions, type AccelEnd, type AccelStep } from '@tgcs/core/setup/accel-cal.ts'
import { Button, Card, cx, showError } from '../../../components/index.ts'
import { link, useSelectedKey } from '../../../stores/index.ts'
import flat from '../../../../assets/setup/acc_flat.png?url'
import left from '../../../../assets/setup/acc_left.png?url'
import right from '../../../../assets/setup/acc_right.png?url'
import down from '../../../../assets/setup/acc_nose_down.png?url'
import up from '../../../../assets/setup/acc_nose_up.png?url'
import back from '../../../../assets/setup/acc_upside_down.png?url'
import { About, Said, SetupPage, useArmed } from './parts.tsx'

const pictures = [flat, left, right, down, up, back]
/** The part of each with something in it, from the top, right, bottom and left in hundredths: without the room round them they fill their tiles. TP ContentOf */
const content = ['36.5 9 44.5 10.5', '2 22 2.3 23', '3.5 31.5 4 23', '13.5 12 12 13', '15 11.5 12.7 14.5', '44.5 9 36.7 10'].map((c) => `inset(${c.split(' ').map((n) => `${n}%`).join(' ')})`)
type Told = { ok: boolean; text: string }
export default function Accel() {
  const key = useSelectedKey() ?? '', armed = useArmed()
  const [step, setStep] = useState<AccelStep>(), [end, setEnd] = useState<AccelEnd>(), [busy, setBusy] = useState<'level' | 'simple'>(), [told, setTold] = useState<{ level?: Told; simple?: Told }>({})
  const run = useRef<AbortController>(undefined)
  useEffect(() => () => run.current?.abort(), [key])
  const start = async () => {
    const abort = (run.current = new AbortController())
    setEnd(undefined)
    setStep({ pos: 0, ready: false })
    try { setEnd(await link.call('accel.calibrate', { vehicle: key }, { signal: abort.signal, onProgress: setStep })) } catch (e) { if (!abort.signal.aborted) void showError('Accel Calibration', e) }
    run.current = undefined
    setStep(undefined)
  }
  const other = async (what: 'level' | 'simple') => {
    setBusy(what)
    setTold({})
    try {
      const r = await link.call('vehicle.command', { vehicle: key, command: MAV_CMD.PREFLIGHT_CALIBRATION, params: [0, 0, 0, 0, what === 'level' ? 2 : 4], requireAck: true })
      const ok = r.outcome === 'accepted'
      setTold({ [what]: { ok, text: ok ? (what === 'level' ? 'Done. The vehicle takes how it is now as level.' : 'Calibrated.') : r.outcome === 'timeout' || r.outcome === 'sent' ? "The vehicle didn't answer. Check the connection, then try again."
        : what === 'level' ? "The vehicle didn't take this as level. It has to be disarmed, still and nearly level." : "The vehicle wasn't calibrated. It has to be disarmed, level and still." } })
    } catch (e) { void showError('Accel Calibration', e) }
    setBusy(undefined)
  }
  const pos = step?.pos ?? 0, now = positions.find((p) => p.pos === pos), idle = step === undefined && busy === undefined && !armed
  const side = (what: 'level' | 'simple', title: string, text: string, button: string) => (
    <Card title={title}><About>{text}</About><div><Button busy={busy === what} disabled={!idle && busy !== what} onClick={() => void other(what)}>{button}</Button></div>
      {busy === what ? <Said>Keep the vehicle still…</Said> : told[what] && <Said tone={told[what].ok ? 'good' : 'bad'}>{told[what].text}</Said>}</Card>
  )
  return (
    <SetupPage title="Accel Calibration">
      <div className="two">
        <Card title="Calibrate Accel">
          {!step ? <>
            <About>Six positions, one after another.</About>
            <div><Button variant="primary" disabled={!idle} onClick={() => void start()}>Calibrate Accel</Button></div>
            {armed && <Said tone="caution">The vehicle is armed. Disarm it to calibrate.</Said>}
            {end && <Said tone={end.ok ? 'good' : 'bad'}>{end.text}</Said>}
          </> : <div className="fx g16 wrap" aria-live="polite">
            <img src={pictures[Math.max(0, pos - 1)]} alt="" width={200} height={200} style={{ opacity: now ? 1 : 0.35 }} />
            <div className="col g8 grow" style={{ minWidth: 220 }}>
              <span className="cap">{now ? `${pos} of 6` : ''}</span>
              <h3 className="n" style={{ fontSize: 17 }}>{now ? `Place the vehicle ${now.name}` : step.said ?? 'Keep the vehicle still'}</h3>
              <About>{!now && !step.ready ? 'The first position comes in a few seconds.' : !step.ready ? 'Hold it still…' : `${pos === 1 ? 'Just as it flies level: this is what the vehicle takes as level. Hold it still' : 'Hold it still there'}, then press "Click when Done".`}</About>
              <div className="steps" aria-hidden>{positions.map((p) => <i key={p.pos} className={p.pos < pos || (p.pos === pos && !step.ready) ? 'on' : ''} />)}</div>
              <div className="fx g8"><Button variant="primary" disabled={!step.ready} onClick={() => void link.call('accel.confirm', { vehicle: key }).catch((e: unknown) => showError('Accel Calibration', e))}>Click when Done</Button><Button onClick={() => run.current?.abort()}>Cancel</Button></div>
            </div>
          </div>}
          <div className="poses">{positions.map((p, i) => <div key={p.pos} className={cx('pose', p.pos === pos && 'now')} aria-current={p.pos === pos || undefined}><img src={pictures[i]} alt="" style={{ objectViewBox: content[i] } as CSSProperties} /><span>{p.short}</span></div>)}</div>
        </Card>
        <div className="col g12">
          {side('level', 'Calibrate Level', 'Takes how the vehicle is now as level.', 'Calibrate Level')}
          {side('simple', 'Simple Accel Cal', 'For large vehicles: the level position only.', 'Simple Accel Cal')}
        </div>
      </div>
    </SetupPage>
  )
}
