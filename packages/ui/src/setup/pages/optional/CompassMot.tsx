/** TP ConfigCompassMot.cs and its Layout. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CompassMotStatus } from '@tgcs/core/api/compassmot.ts'
import { Button, Card, showError } from '../../../components/index.ts'
import { TimePlot, type PlotSeries } from '../../../plots/TimePlot.tsx'
import { link, useMessages, useSelectedKey } from '../../../stores/index.ts'
import { Said, SetupPage, useArmed } from '../mandatory/parts.tsx'
import { Reading, Readings } from './parts.tsx'

const STEPS = [
  ['Have it push down', 'Turn the propellers over and move each to the next motor, so they push the vehicle at the ground. Tie it down as well.'],
  ['Start', 'With the battery plugged in and the throttle all the way down.'],
  ['Raise the throttle', 'Slowly, up to between half and three quarters. Hold it there for ten seconds, and bring it all the way down.'],
  ['Finish', 'With the throttle down again. Then put the propellers back as they were.'],
] as const
const SERIES: PlotSeries[] = [{ label: 'Interference', color: '--cy' }, { label: 'Current', color: '--yl', axis: 'right' }]
const one = (v: number | undefined) => (v === undefined ? '–' : v.toFixed(1))

export default function CompassMot() {
  const key = useSelectedKey(), armed = useArmed(), messages = useMessages()
  const [state, setState] = useState<'idle' | 'asked' | 'running'>('idle')
  const [end, setEnd] = useState<{ ok: boolean; text: string }>()
  const [since, setSince] = useState<number>()
  const [seen, setSeen] = useState<readonly CompassMotStatus[]>([])
  const run = useRef<AbortController>(undefined), [on, setOn] = useState('')
  // leaving the page stops the motors
  useEffect(() => () => run.current?.abort(), [])
  const start = async () => {
    if (!key) return
    const mine = new AbortController()
    run.current = mine
    setOn(key)
    setSeen([])
    setEnd(undefined)
    setSince(Date.now())
    setState('asked')
    try {
      setEnd(await link.call('compassmot.run', { vehicle: key }, { signal: mine.signal, onProgress: (p) => (p === 'started' ? setState('running') : setSeen((s) => [...s, p])) }))
    } catch (e) {
      await showError('Compass/Motor Calibration', e)
    }
    setState('idle')
  }
  const last = seen.at(-1)
  const data = useMemo(() => {
    const by = [...seen].sort((a, b) => a.throttle - b.throttle)
    return [by.map((s) => s.throttle), by.map((s) => s.interference), by.map((s) => s.current)]
  }, [seen])
  const said = since === undefined ? [] : messages.filter((m) => m.time >= since).slice(-5)
  return (
    <SetupPage title="Compass/Motor Calib" warning="The motors spin during this calibration.">
      <div className="opt-page col g12">
        <div className="cards">
          <Card title="Calibrate">
            <ol className="col g8" style={{ margin: 0, paddingLeft: 18 }}>{STEPS.map(([name, text]) => <li key={name}><b>{name}</b><p className="about">{text}</p></li>)}</ol>
            <div className="fx g8 wrap">
              {state === 'idle'
                ? <Button variant="primary" disabled={!key || armed} tip={armed ? 'Disarm the vehicle first' : undefined} onClick={() => void start()}>Start</Button>
                : <><Button variant="primary" disabled={state !== 'running'} onClick={() => void link.call('compassmot.finish', { vehicle: on }).catch((e: unknown) => showError('Compass/Motor Calibration', e))}>Finish</Button><Button variant="danger" onClick={() => run.current?.abort()}>Cancel</Button></>}
              {state !== 'idle' ? <Said>{state === 'asked' ? 'Asking the vehicle to start…' : 'Running: raise the throttle slowly.'}</Said> : end && <Said tone={end.ok ? 'good' : 'bad'}>{end.text}</Said>}
            </div>
          </Card>
          <Card title="What it measures">
            <Readings>
              <Reading name="Throttle" unit="%">{one(last?.throttle)}</Reading>
              <Reading name="Current" unit="A">{one(last?.current)}</Reading>
              <Reading name="Interference" unit="%">{one(last?.interference)}</Reading>
            </Readings>
            <div className="kv"><span className="t2 grow">Compensation, X, Y and Z</span><span className="n">{last ? [last.x, last.y, last.z].map((v) => v.toFixed(2)).join(', ') : '–'}</span></div>
            <span className="cap">The vehicle says</span>
            <div className="says" role="log" aria-label="The vehicle says">{said.length === 0 ? <span className="t3">Nothing yet.</span> : said.map((m, i) => <span key={i}>{m.text}</span>)}</div>
          </Card>
        </div>
        <Card title="By throttle">
          <p className="about">Interference on the left axis, in percent: under 30 is fine, over 60 the compass needs to be moved away from the wires. Current on the right, in amperes.</p>
          <div className="col" style={{ height: 260 }}>
            {seen.length < 2 ? <p className="about" style={{ margin: 'auto' }}>It shows as the throttle goes up.</p>
              : <TimePlot label="Interference and current by throttle" series={SERIES} data={data} all={[0, 100]} left={[0, 100]} right={[0, Math.max(10, ...data[2]!) * 1.1]} xText={(x) => `${Math.round(x)} %`} />}
          </div>
        </Card>
      </div>
    </SetupPage>
  )
}
