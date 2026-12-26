/** TP ConfigFailSafe.cs and its Layout: a card for each thing that can fail, read as a sentence. */
import { useState, type ReactNode } from 'react'
import { channelFunction, isReceived, sticksOf } from '@tgcs/core/setup/channels.ts'
import { failsafeNames, nameOf, whatHappens, type FailsafeSetting } from '@tgcs/core/setup/failsafe.ts'
import { Button, Card, cx, Icon } from '../../../components/index.ts'
import { ParamCheck, ParamNumber, ParamSelect } from '../../../params/index.ts'
import { useParams } from '../../../stores/index.ts'
import { navigate } from '../../../shell/navigation.ts'
import { About, isRover, LinkTo, PulseBar, SetupPage, Table, Tr, useFirmware, useOptionName, usePulses } from './parts.tsx'

type Lost = 'battery' | 'radio' | 'ground'
export default function Failsafe() {
  const params = useParams(), firmware = useFirmware(), name = useOptionName(), rover = isRover(firmware)
  const [lost, setLost] = useState<Lost>('battery')
  const has = (w: FailsafeSetting) => nameOf(params, w) !== undefined
  const num = (w: FailsafeSetting, label: string, unit: string, min: number, max: number, step = 1, decimals = 0) => has(w) && <ParamNumber name={failsafeNames[w]} label={label} unit={unit} min={min} max={max} step={step} decimals={decimals} width={104} />
  const act = (w: FailsafeSetting, label: string) => has(w) && <ParamSelect name={failsafeNames[w]} label={label} width={210} />
  // words stay with the box after them when the line is broken
  const line = (...parts: ReactNode[]) => {
    const there = parts.filter((p) => p !== false), words = (p: ReactNode) => typeof p === 'string'
    return there.some((p) => !words(p)) && (
      <div className="fx g10 wrap" style={{ minHeight: 34 }}>
        {there.map((p, i) => (words(p) && i < there.length - 1 && !words(there[i + 1]) ? null
          : <span key={i} className={cx('fx g10', words(p) && 't2')}>{i > 0 && !words(p) && words(there[i - 1]) && <span className="t2">{there[i - 1]}</span>}{p}</span>))}
      </div>
    )
  }
  // a plane and a rover have whether to act on each, and one thing to do for both
  const both = has('both'), long = has('longTimeout')
  const option = (p: string) => name(p, params.get(p)?.value ?? 0) ?? `${params.get(p)?.value ?? ''}`
  const story = whatHappens(params, lost, option)
  const groundOn = (params.get(nameOf(params, 'groundEnable') ?? '')?.value ?? 0) !== 0
  const card = (what: Lost, title: string, children: ReactNode) => <Card title={title} aria-label={title} active={lost === what} onFocusCapture={() => setLost(what)} onPointerDown={() => setLost(what)}>{children}</Card>
  const ins = usePulses('in', 8), outs = usePulses('out', 8), throttle = sticksOf(params).throttle
  const floor = params.get(nameOf(params, 'throttleValue') ?? '')?.value ?? 0
  return (
    <SetupPage title="FailSafe" warning={`Remove the propellers${rover ? ' or lift the wheels' : ''} before testing a failsafe.`}
      actions={<LinkTo href={`https://ardupilot.org/${firmware === 'ArduCopter2' ? 'copter/docs/failsafe-landing-page.html' : rover ? 'rover/docs/rover-failsafes.html' : 'plane/docs/apms-failsafe-function.html'}`}>Wiki</LinkTo>}>
      <div className="two wide">
        <div className="col g12" style={{ minWidth: 0 }}>
          {card('battery', 'Battery', has('lowVoltage') ? <>
            {line('When the voltage falls under', num('lowVoltage', 'Low voltage', 'V', 0, 99, 0.1, 1), has('lowTimer') && 'for at least', num('lowTimer', 'Low voltage for', 's', 0, 120), has('lowCapacity') && 'or less than this is left', num('lowCapacity', 'Low capacity', 'mAh', 0, 99_999), has('lowAction') && 'then', act('lowAction', 'What to do at a low battery'))}
            {has('criticalVoltage') && line('When it falls further, under', num('criticalVoltage', 'Critical voltage', 'V', 0, 99, 0.1, 1), has('criticalCapacity') && 'or less than this is left', num('criticalCapacity', 'Critical capacity', 'mAh', 0, 99_999), has('criticalAction') && 'then', act('criticalAction', 'What to do at a critical battery'))}
          </> : <About>There is no battery monitor. Set one up on Battery Monitor first.</About>)}
          {card('radio', 'Radio', has('throttleEnable') ? <>
            {both && line('Act when it is lost', act('throttleEnable', 'Act when the radio is lost'))}
            {line('When the throttle falls under', num('throttleValue', 'Throttle failsafe value', 'µs', 800, 1200), both && has('timeout') && 'for at least', both && num('timeout', 'Failsafe timeout', 's', 0, 100, 0.1, 1), !both && 'then', !both && act('throttleEnable', 'What to do without the radio'))}
            {long && line(has('shortTimeout') && 'for at least', num('shortTimeout', 'Short failsafe after', 's', 0, 100, 0.1, 1), has('shortTimeout') ? 'then' : 'What to do at once', act('shortAction', 'Short failsafe action'))}
            {long && line('When it is still lost after', num('longTimeout', 'Long failsafe after', 's', 0, 300, 0.1, 1), 'then', act('both', 'Long failsafe action'))}
            {both && !long && line('then', act('both', 'Failsafe action'))}
            {has('throttleAction') && <ParamCheck name={failsafeNames.throttleAction}>Return to launch, or land without GPS</ParamCheck>}
          </> : <About>This vehicle has no failsafe for the radio.</About>)}
          {card('ground', 'Ground station', has('groundEnable') ? <>
            {both && line('Act when it is lost', act('groundEnable', 'Act when the ground station is lost'))}
            {line(has('groundTimeout') && 'When nothing is heard for', num('groundTimeout', 'Ground station timeout', 's', 2, 120, 1, 0), !both && 'then', !both && act('groundEnable', 'What to do without the ground station'))}
            {both && line('then', <b key="b">{groundOn ? `As for the radio${long ? `, after ${params.get('FS_LONG_TIMEOUT')?.value ?? 0} s` : ''}: ${option(nameOf(params, 'both')!)}` : 'Nothing'}</b>)}
          </> : <About>This vehicle has no failsafe for the ground station.</About>)}
          <h3 className="n">Radio and servos now</h3>
          <Table label="Radio and servos now" columns="24px minmax(80px,1fr) minmax(90px,2fr) 48px minmax(80px,1fr) minmax(90px,2fr) 48px" least={560} heads={['Ch', 'Radio', '', '', 'Output', '', 'Servo']}>
            {ins.map((v, i) => {
              const n = i + 1, f = Math.round(params.get(`SERVO${n}_FUNCTION`)?.value ?? 0), out = outs[i]!
              return <Tr key={n} cells={[<span className="t3" key="n">{n}</span>, channelFunction(params, n, rover, name), <PulseBar key="i" value={v} label={`Channel ${n}`} bad={n === throttle ? [floor] : []} />, isReceived(v) ? v : '–',
                f ? name(`SERVO${n}_FUNCTION`, f) ?? f : '', <PulseBar key="o" value={out} label={`Output ${n}`} />, isReceived(out) ? out : '–']} />
            })}
          </Table>
        </div>
        <Card aria-label="What will happen">
          <span className="cap">{story.title}</span><h3 className="n" style={{ fontSize: 16 }}>What will happen</h3>
          {story.moments.map((m) => <div className="moment" key={m.at + m.text}><b>{m.at}</b><span>{m.text}</span></div>)}
          {story.warnings.map((w) => <div className="fx g8" key={w}><Icon name="warn" size={14} className="yl" /><span>{w}</span></div>)}
          <Button icon="cube" style={{ marginTop: 10 }} onClick={() => navigate('sitl')}>Try it in SITL</Button>
        </Card>
      </div>
    </SetupPage>
  )
}
