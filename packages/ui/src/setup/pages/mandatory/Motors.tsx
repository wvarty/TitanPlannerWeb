/** Motor Setup. TP ConfigMotorTest.cs and its Layout, ConfigFixedWingMotorTest.cs. A motor only turns while the switch on the page is on. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CommandResult } from '@tgcs/core/api/link.ts'
import layouts from '../../../../../core/data/APMotorLayout.json'
import { assignTwin, findWingMotors, moveWingMotor, THROTTLE, throttlePwm, type WingMotor } from '@tgcs/core/setup/fixed-wing-motors.ts'
import { CLASS } from '@tgcs/core/setup/motor-frame.ts'
import { assignMotor, frameOf, functionOf, MAX_SERVOS, motorOf, motorsOf, MotorTestRun, swapMotors, type Motor, type MotorLayouts } from '@tgcs/core/setup/motors.ts'
import { canReverse, isReversed, onDShot, reversal, REVERSE_MASK } from '@tgcs/core/setup/motor-reversal.ts'
import type { Write } from '@tgcs/core/setup/types.ts'
import { Button, Card, Checkbox, confirm, Icon, NumberField, Select, showError, showMessage, Switch, toast } from '../../../components/index.ts'
import { ParamSelect, useMeta } from '../../../params/index.ts'
import { link, readMessages, useParams, useSelectedKey, useSelectedVehicle } from '../../../stores/index.ts'
import { useShortcut } from '../../../shell/shortcuts.ts'
import { drive, LeftOver, tellDrive, useFunctions } from './outputs.tsx'
import { FrameDrawing, useFrame } from './frames.tsx'
import { About, isPlaneFirmware, isRover, LinkTo, ParamRow, RebootCard, refusal, Setting, SetupPage, Table, Tr, useArmed, useFirmware, useNow, useOptionName, writeAll } from './parts.tsx'

export default function Motors() {
  const key = useSelectedKey(), params = useParams(), firmware = useFirmware()
  const wing = isPlaneFirmware(firmware) && params.get('Q_ENABLE')?.value !== 1
  return wing ? <Wing key={key} /> : <Multirotor key={key} />
}
/** Off each time the page is opened. */
function useSafety(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false)
  useEffect(() => () => setOn(false), [])
  return [on, setOn]
}
const Safety = ({ on, onChange, children }: { on: boolean; onChange(on: boolean): void; children: ReactNode }) => (
  <Card active={on} aria-label="Safety">
    <div className="fx g12 wrap"><Switch label="The propellers are off: let the motors spin" checked={on} onChange={onChange} /><b>The propellers are off: let the motors spin</b></div>
    <About>{children}</About>
  </Card>
)
const Foot = ({ text, wrong, running, label, onStop, children }: { text: string; wrong?: boolean; running: boolean; label: string; onStop(): void; children?: ReactNode }) => (
  <div className="foot" aria-label="Motor test">
    <Button variant="danger" size="large" onClick={onStop}>{label}</Button><span role="status" className={wrong ? 'rd n' : running ? 'n' : 't2'}>{text}</span>{children}<span className="t3" style={{ marginLeft: 'auto' }}>Esc stops all motors</span>
  </div>
)

/** Sets or clears its output's reversal: it stays with the output when the motor is moved. */
const Reverse = ({ of, servo, disabled, onChange }: { of: string; servo: number; disabled: boolean; onChange(reversed: boolean): void }) => {
  const params = useParams(), tip = useMeta()(REVERSE_MASK)?.description
  if (servo <= 0 || !canReverse(params)) return null
  return <Checkbox label={`Reverse ${of}`} checked={isReversed(params, servo)} disabled={disabled} tip={tip} onChange={onChange} />
}
const ReverseReboot = () => <RebootCard>The autopilot reverses a motor from when it starts. One set back to its own way also needs its battery unplugged and plugged back in.</RebootCard>
const notDShot = (servo: number, motor: string) => `Servo ${servo} isn't set to DShot, so its ESC can't be told to turn ${motor} the other way. Swap two of the motor's three wires instead.`
const reversedText = (motor: string, reversed: boolean) => reversed ? `${motor} turns the other way once the vehicle is rebooted.` : `${motor} turns its own way again once the vehicle is rebooted and its battery unplugged and plugged back in.`

function Multirotor() {
  const key = useSelectedKey() ?? '', v = useSelectedVehicle(), params = useParams(), name = useOptionName()
  const motors = motorsOf(params, v?.type ?? 0, layouts as MotorLayouts), f = frameOf(params), frame = useFrame(f?.frameClass ?? -1, f?.frameType ?? -1)
  const [safe, setSafe] = useSafety(), [throttle, setThrottle] = useState(5), [seconds, setSeconds] = useState(2)
  const [status, setStatus] = useState<{ text: string; wrong?: boolean }>(), [asked, setAsked] = useState<Motor>(), [busy, setBusy] = useState(false), [reboots, setReboots] = useState(false), rover = isRover(useFirmware())
  const run = useRef(new MotorTestRun()), pending = useRef(0), stops = useRef(0), [live, setLive] = useState(false)
  const now = useNow(100, live)
  useEffect(() => { if (live && pending.current === 0 && !run.current.isRunning(now)) setLive(false) }, [live, now])
  const stop = async () => {
    stops.current++
    run.current.stop()
    setLive(false)
    setAsked(undefined)
    setStatus({ text: 'Stopping' })
    try {
      const r = await link.call('motor.stop', { vehicle: key, motors: Math.max(motors.length, 1) })
      setStatus(r.outcome === 'accepted' ? { text: 'Stopped.' } : { wrong: true, text: `The motors may still turn: keep clear, and press Stop again. ${refusal(r) ?? ''}` })
    } catch (e) { setStatus({ wrong: true, text: `The motors may still turn: keep clear, and press Stop again. ${String(e)}` }) }
  }
  useShortcut('Escape', 'Stop all motors', () => void stop())
  // motors don't go on turning once the page is left
  const count = motors.length
  useEffect(() => () => {
    if (run.current.isRunning(Date.now()) || pending.current > 0) link.call('motor.stop', { vehicle: key, motors: Math.max(count, 1) }).catch((e: unknown) => showError('Motor Setup', e))
    stops.current++
    run.current.stop()
  }, [key, count])
  const tell = (r: CommandResult): boolean => {
    if (r.outcome === 'accepted') return true
    const said = readMessages(key).at(-1)?.text
    setStatus({ wrong: true, text: r.outcome === 'timeout' || r.outcome === 'sent' ? "The vehicle doesn't answer. Check the link to it." : `The autopilot refused: ${/^[A-Z_]+$/.test(r.text) && said && /motor/i.test(said) ? said : r.text}` })
    return false
  }
  const send = async (list: Motor[], inOrder = 0) => {
    if (!safe) return
    setStatus(undefined)
    const told = stops.current
    for (const m of list) {
      pending.current++
      setLive(true)
      try {
        const r = await link.call('motor.test', { vehicle: key, motor: m.order, throttle, seconds, count: inOrder })
        // stopped while the vehicle answered: the rest must not start
        if (stops.current !== told || !tell(r)) break
        if (inOrder > 0) run.current.startInOrder(inOrder, seconds, Date.now())
        else run.current.start(m.order, seconds, Date.now())
      } catch (e) { setStatus({ wrong: true, text: String(e) }); break } finally { pending.current-- }
    }
  }
  const spinning = live ? run.current.spinning(now) : [], running = live && (run.current.isRunning(now) || pending.current > 0), letters = motors.filter((m) => spinning.includes(m.order)).map((m) => m.letter)
  const placeOf = (m: Motor) => frame?.motors.find((a) => a.letter === m.letter)?.place ?? ''
  const left = live ? Math.max(0, run.current.left(now)) : 0
  const spins = letters.length === 0 ? running ? run.current.isInOrder(now) ? 'On to the next motor' : 'Starting' : undefined
    : letters.length === motors.length && letters.length > 1 ? 'All motors are spinning' : letters.length > 1 ? `Motors ${letters.slice(0, -1).join(', ')} and ${letters.at(-1)!} are spinning`
      : `Motor ${letters[0]!} is spinning${placeOf(motors.find((m) => m.letter === letters[0])!) ? `: ${placeOf(motors.find((m) => m.letter === letters[0])!).toLowerCase()}` : ''}`
  const question = asked && `Servo ${asked.servo} was spun. Which motor turned? Press This One at it${frame ? ', or click it on the drawing' : ''}, and the outputs are set to match.`
  const nameOfFunction = (x: number) => { const m = motors.find((a) => a.number === motorOf(x)); return m ? `Motor ${m.letter}` : name('SERVO1_FUNCTION', x) ?? `Function ${x}` }
  const write = async (writes: Write[], text: string): Promise<boolean> => {
    setBusy(true)
    const done = await writeAll(writes, key)
    if (done) setStatus({ text })
    setBusy(false)
    return done
  }
  const reverse = async (m: Motor, reversed: boolean) => {
    if (reversed && !onDShot(params, m.servo, true, rover)) return setStatus({ wrong: true, text: notDShot(m.servo, `motor ${m.letter}`) })
    if (await write(reversal(params, m.servo, reversed), reversedText(`Motor ${m.letter}`, reversed))) setReboots(true)
  }
  const assign = async (m: Motor, servo: number) => {
    if (servo === m.servo) return
    const on = servo > 0 ? functionOf(params, servo) : 0
    if (on !== 0 && !(await confirm({ title: 'Motor Setup', text: `Servo ${servo} is set to ${nameOfFunction(on)}. Put motor ${m.letter} on it instead?`, action: 'Yes', cancel: 'No' }))) return
    await write(assignMotor(params, m, servo), `Motor ${m.letter} is on ${servo > 0 ? `Servo ${servo} now. Spin it to check.` : 'no output now.'}`)
  }
  const turned = async (m: Motor) => {
    const spun = asked!
    setAsked(undefined)
    if (m.order === spun.order) return setStatus({ text: `Servo ${spun.servo} turns motor ${spun.letter}, as it is set to.` })
    await write(swapMotors(spun, m), `Servo ${spun.servo} is motor ${m.letter}'s now${m.servo > 0 ? `, and Servo ${m.servo} motor ${spun.letter}'s. Spin them to check.` : '. Spin it to check.'}`)
  }
  const outputs = Array.from({ length: MAX_SERVOS }, (_, i) => i + 1).filter((s) => params.has(`SERVO${s}_FUNCTION`))
  if (motors.length === 0 || f?.frameClass === CLASS.heli) return <SetupPage title="Motor Setup"><About>This kind of frame has no motors to spin here.</About></SetupPage>
  const can = safe && !busy
  return (
    <SetupPage title="Motor Setup" warning="Remove the propellers" actions={f && <div className="fx g8"><ParamSelect name={f.classParam} label="Frame class" width={150} /><ParamSelect name={f.typeParam} label="Frame type" width={150} /></div>}>
      <Safety on={safe} onChange={(on) => { setSafe(on); if (!on && running) void stop() }}>Take the propellers off first. A motor starts as soon as you press Spin, and the vehicle doesn&apos;t have to be armed.</Safety>
      {reboots && <ReverseReboot />}
      <Card title="Test"><div className="fx g12 wrap">
        <label className="fx g8">Throttle<NumberField aria-label="Throttle" value={throttle} min={-100} max={100} decimals={0} unit="%" width={90} onChange={setThrottle} /></label>
        <label className="fx g8">Duration<NumberField aria-label="Duration" value={seconds} min={1} max={999} decimals={0} unit="s" width={90} onChange={setSeconds} /></label>
        <span className="t2">All motors</span><Button disabled={!can || running} onClick={() => void send(motors)}>Spin All</Button><Button disabled={!can || running} onClick={() => void send([motors[0]!], motors.length)}>One by One</Button>
      </div></Card>
      <div className="two">
        <Table label="Motors" columns="80px minmax(100px,1.4fr) 60px minmax(120px,1fr) 64px 170px" least={670} heads={['Motor', 'Position', 'Turns', 'Output', 'Reverse', asked ? 'Which one turned?' : 'Test']}>
          {motors.map((m) => {
            const on = spinning.includes(m.order)
            return <Tr key={m.order} label={`Motor ${m.letter}`} now={on} cells={[<b key="m" data-tip={`Motor ${m.number}`}>{m.letter} <span className="t3">{m.number}</span></b>, placeOf(m), <span key="t" className={m.turns === 'CW' ? 'gn' : 'cy'} data-tip={m.turns === 'CW' ? 'Clockwise, seen from above' : 'Counterclockwise, seen from above'}>{m.turns}</span>,
              <Select key="o" label={`Output of motor ${m.letter}`} width={130} value={m.servo} disabled={busy || running} onChange={(s) => void assign(m, s)} options={[{ value: 0, label: 'Not assigned' }, ...outputs.map((s) => ({ value: s, label: `Servo ${s}`, hint: functionOf(params, s) === 0 || s === m.servo ? undefined : nameOfFunction(functionOf(params, s)) }))]} />,
              <Reverse key="r" of={`motor ${m.letter}`} servo={m.servo} disabled={busy || running || asked !== undefined} onChange={(on) => void reverse(m, on)} />,
              asked ? <Button size="small" onClick={() => void turned(m)}>This One</Button> : <>
                <Button size="small" variant={on ? 'danger' : 'default'} disabled={!can} aria-label={on ? 'Stop' : `Spin motor ${m.letter}`} onClick={() => void (on ? stop() : send([m]))}>{on ? 'Stop' : 'Spin'}</Button>
                <Button size="small" disabled={!can || m.servo === 0} aria-label={`Identify motor ${m.letter}`} tip="Wrong motor? Spin it and say which one turned: the outputs are then set to match" onClick={() => { setAsked(m); void send([m]) }}>Identify</Button></>]} />
          })}
        </Table>
        <div className="col g12">
          {frame && <Card><FrameDrawing frame={frame} label={`${name(f!.classParam, f!.frameClass) ?? ''} ${name(f!.typeParam, f!.frameType) ?? ''}`} letters spinning={letters} size="100%" onPick={asked ? (l) => { const m = motors.find((a) => a.letter === l); if (m) void turned(m) } : undefined} /></Card>}
          {(params.has('MOT_SPIN_ARM') || params.has('Q_M_SPIN_ARM')) && <Card title="Slowest spin"><ParamRow title="Spin when armed" of={['MOT_SPIN_ARM', 'Q_M_SPIN_ARM']} min={0} max={1} step={0.01} decimals={2} /><ParamRow title="Spin minimum" of={['MOT_SPIN_MIN', 'Q_M_SPIN_MIN']} min={0} max={1} step={0.01} decimals={2} /></Card>}
          <LinkTo href="https://ardupilot.org/copter/docs/connect-escs-and-motors.html#motor-order-diagrams">Read the Guide</LinkTo>
        </div>
      </div>
      <Foot label="Stop" running={running} wrong={status?.wrong ?? false} text={status?.wrong ? status.text : spins ? `${spins}${left > 0 ? ` ${(left / 1000).toFixed(1)} s left` : ''}` : question ?? status?.text ?? (safe ? 'Ready.' : 'Turn the switch on to spin a motor.')} onStop={() => void stop()}>
        {asked && !running && <><Button disabled={!can} onClick={() => void send([asked])}>Spin Again</Button><Button onClick={() => setAsked(undefined)}>Cancel</Button></>}
      </Foot>
    </SetupPage>
  )
}

const SETTING = 'FixedWingMotorTest_Borrowed', ZERO = 500, GAP = 500
let warned = false
function Wing() {
  const key = useSelectedKey() ?? '', v = useSelectedVehicle(), params = useParams(), armed = useArmed(), functions = useFunctions(SETTING), name = useOptionName()
  const found = findWingMotors(functions), motors: WingMotor[] = found.length > 0 ? found : [{ name: 'Motor', servo: 0, function: THROTTLE }]
  const [safe, setSafe] = useSafety(), [throttle, setThrottle] = useState(5), [seconds, setSeconds] = useState(2), [asked, setAsked] = useState<number>(), [busy, setBusy] = useState(false)
  const [test, setTest] = useState<{ plan: { name: string; from: number; to: number }[]; at?: number }>(), [stopping, setStopping] = useState(false)
  const [said, setSaid] = useState<string>(), [reboots, setReboots] = useState(false)
  const now = useNow(100, test !== undefined)
  const stop = () => {
    if (test) setStopping(true)
    void link.call('outputs.stop', { vehicle: key }).catch((e: unknown) => showError('Motor Setup', e))
  }
  useShortcut('Escape', 'Stop all motors', stop)
  const active = useRef(false)
  useEffect(() => { active.current = test !== undefined })
  useEffect(() => () => { if (active.current) link.call('outputs.stop', { vehicle: key }).catch((e: unknown) => showError('Motor Setup', e)) }, [key])
  const nameOf = (f: number) => name('SERVO1_FUNCTION', f) ?? `function ${f}`
  const of = (servo: number, what: string, without: number) => params.get(`SERVO${servo}_${what}`)?.value ?? without
  const spin = async (list: WingMotor[], inOrder = false): Promise<boolean> => {
    if (!safe || test) return false
    setSaid(undefined)
    if (armed) { void showMessage('Motor Setup', 'Disarm the vehicle to test its motors.'); return false }
    if (!warned && !(await confirm({ title: 'Motor Setup', action: 'OK', danger: true, text: "ArduPlane has no motor test for a plane's motors, so this page spins one itself: it sets the motor's output to no function, drives the output, and sets the function back when the test ends.\n\n"
      + 'Remove the propellers. If the link drops during a test, the motor keeps running until the vehicle is powered off, or the link is back and this page is opened again to set the output back.' }))) return false
    warned = true
    const at = (i: number) => ZERO + (inOrder ? i * (seconds * 1000 + GAP) : 0)
    const outputs = list.map((m, i) => {
      const pwm = (p: number) => throttlePwm(of(m.servo, 'MIN', 1100), of(m.servo, 'MAX', 1900), of(m.servo, 'REVERSED', 0) !== 0, p), zero = pwm(0), from = at(i), to = from + seconds * 1000
      return { servo: m.servo, rest: zero, path: [[0, zero], [from, zero], [from, pwm(throttle)], [to, pwm(throttle)]] as [number, number][] }
    })
    setStopping(false)
    const plan = list.map((m, i) => ({ name: m.name, from: at(i), to: at(i) + seconds * 1000 }))
    setTest({ plan })
    let how = 'failed'
    try {
      const end = await drive(key, v!.sysid, SETTING, functions, outputs, () => setTest((t) => t && { at: Date.now(), ...t }))
      how = end.how
      void tellDrive(end, 'motor')
    } catch (e) { void showError('Motor test failed', e) }
    setTest(undefined)
    setStopping(false)
    return how === 'done'
  }
  const reverse = async (m: WingMotor, reversed: boolean) => {
    // a plane's motors are on DShot only by the BLHeli mask
    if (reversed && !onDShot(params, m.servo, false, false)) return showMessage('Motor Setup', notDShot(m.servo, 'the motor'))
    setBusy(true)
    setSaid(undefined)
    if (await writeAll(reversal(params, m.servo, reversed), key)) {
      setReboots(true)
      setSaid(reversedText(m.name, reversed))
    }
    setBusy(false)
  }
  const write = async (m: Map<number, number>) => {
    setBusy(true)
    setSaid(undefined)
    for (const [servo, value] of m) if (!(await writeAll([{ name: `SERVO${servo}_FUNCTION`, value }], key))) break
    setBusy(false)
  }
  const move = async (m: WingMotor, target: number) => {
    if (target === m.servo) return
    if (target === 0) return write(new Map([[m.servo, 0]]))
    const on = functions.get(target) ?? 0
    if (on !== 0 && !(await confirm({ title: 'Motor Setup', action: 'Yes', cancel: 'No', text: m.servo > 0 ? `Servo ${target} is set to ${nameOf(on)}. Swap it with Servo ${m.servo} (${nameOf(m.function)})?` : `Servo ${target} is set to ${nameOf(on)}. Set it to ${nameOf(m.function)} instead?` }))) return
    await write(moveWingMotor(m.servo, m.function, target, on))
  }
  const asks = motors.find((m) => m.servo === asked && asked !== 0), two = motors.length === 2
  const answer = async (writes: Map<number, number>, text: string) => {
    setAsked(undefined)
    await write(writes)
    toast({ key: 'motors', title: text, duration: 3000 })
  }
  const on = test?.at === undefined ? [] : test.plan.filter((p) => now - test.at! >= p.from && now - test.at! < p.to)
  const status = test && stopping ? 'Stopping, and setting the output back' : on.length > 1 ? 'All motors are spinning' : on.length > 0 ? `${on[0]!.name} is spinning` : test ? test.at !== undefined && now - test.at > ZERO ? 'On to the next motor' : 'Starting'
    : asks ? `Servo ${asks.servo} was spun. ${two ? `Was it the left or the right motor that turned? ${motors.every((m) => m.function !== THROTTLE) ? 'The outputs are then set to match.' : 'The two outputs are then set to Throttle Left and Throttle Right, which also steer by differential thrust.'}` : 'Which motor turned? Press This One at it, and the outputs are set to match.'}`
      : said ?? (safe ? 'Ready.' : 'Turn the switch on to spin a motor.')
  const can = safe && !busy && !test && found.length > 0
  return (
    <SetupPage title="Motor Setup" warning="Remove the propellers before testing.">
      <LeftOver setting={SETTING} testing={test !== undefined} />
      <Safety on={safe} onChange={(x) => { setSafe(x); if (!x && test) stop() }}>Take the propellers off first. The vehicle has to be disarmed, and its safety switch, if it has one, pressed.</Safety>
      {reboots && <ReverseReboot />}
      <Card title="Test">
        <Setting name="Throttle"><NumberField aria-label="Throttle" value={throttle} min={0} max={100} decimals={0} unit="%" width={90} onChange={setThrottle} /></Setting><Setting name="Duration"><NumberField aria-label="Duration" value={seconds} min={1} max={30} decimals={0} unit="s" width={90} onChange={setSeconds} /></Setting>
        {found.length > 1 && <Setting name="All motors"><Button disabled={!can} onClick={() => void spin(found)}>Spin All</Button><Button disabled={!can} onClick={() => void spin(found, true)}>One by One</Button></Setting>}
      </Card>
      {found.length === 0 && <About>No output is set to a motor yet. Choose the one that the motor&apos;s ESC is plugged into.</About>}
      <Table label="Motors" columns="130px minmax(120px,1fr) minmax(140px,1fr) 64px 180px" least={650} heads={['Motor', 'Function', 'Output', 'Reverse', asks ? 'Which one turned?' : 'Test']}>
        {motors.map((m) => <Tr key={m.name} label={m.name} now={on.some((p) => p.name === m.name)} cells={[<b key="n">{m.name}</b>, nameOf(m.function), <Select key="o" label={`Output of ${m.name}`} width={150} value={m.servo} disabled={busy || test !== undefined} onChange={(s) => void move(m, s)}
          options={[{ value: 0, label: 'Not assigned' }, ...[...functions].map(([s, f]) => ({ value: s, label: `Servo ${s}`, hint: f === 0 || s === m.servo ? undefined : nameOf(f) }))]} />,
          <Reverse key="r" of={m.name} servo={m.servo} disabled={busy || test !== undefined || asks !== undefined} onChange={(on) => void reverse(m, on)} />,
          asks ? two ? m === asks ? <><Button size="small" onClick={() => void answer(assignTwin(asks, motors.find((x) => x !== asks)!, true), 'Set to the left')}>Left</Button><Button size="small" onClick={() => void answer(assignTwin(asks, motors.find((x) => x !== asks)!, false), 'Set to the right')}>Right</Button></> : ''
            : <Button size="small" onClick={() => m === asks ? setAsked(undefined) : void answer(moveWingMotor(asks.servo, asks.function, m.servo, m.function), 'The outputs are set to match')}>This One</Button>
            : <><Button size="small" variant={on.some((p) => p.name === m.name) ? 'danger' : 'default'} disabled={on.some((p) => p.name === m.name) ? false : !can || m.servo === 0} aria-label={on.some((p) => p.name === m.name) ? 'Stop' : `Spin ${m.name}`} onClick={() => on.some((p) => p.name === m.name) ? stop() : void spin([m])}>{on.some((p) => p.name === m.name) ? 'Stop' : 'Spin'}</Button>
              {motors.length > 1 && <Button size="small" disabled={!can || m.servo === 0} aria-label={`Identify ${m.name}`} tip="Wrong motor? Spin it and say which one turned: the outputs are then set to match" onClick={() => void spin([m]).then((ok) => ok && setAsked(m.servo))}>Identify</Button>}</>]} />)}
      </Table>
      <Foot label={found.length > 1 ? 'Stop All Motors' : 'Stop Motor'} running={test !== undefined} text={status} onStop={stop}>
        {asks && !test && <><Button disabled={!can} onClick={() => void spin([asks])}>Spin Again</Button><Button onClick={() => setAsked(undefined)}>Cancel</Button></>}
      </Foot>
      <div className="fx g8"><Icon name="warn" size={14} className="yl" /><About>If the link drops during a test, the motor keeps running until the vehicle is powered off or the link is back.</About></div>
    </SetupPage>
  )
}
