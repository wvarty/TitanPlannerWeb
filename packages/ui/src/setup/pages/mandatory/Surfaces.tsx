/** The Control Surfaces check of spec/docs/06-screens.md. It sends nothing but SERVOn_REVERSED, by a press. */
import { useEffect, useState, type ReactNode } from 'react'
import { isReceived, sticksOf } from '@tgcs/core/setup/channels.ts'
import { checksOf, stepsOf, stickOf, surfacesOf, type Check, type Step, type Surface, type SurfaceKind, type Way } from '@tgcs/core/setup/surfaces.ts'
import { say } from '../../../speech/speaker.ts'
import { useTouch } from '../../../stores/form.ts'
import { Button, Card, Checkbox, cx, IconButton, LinkButton, Tag } from '../../../components/index.ts'
import { useParamValue } from '../../../params/index.ts'
import { useField, useParams, useSelectedKey, useSetting } from '../../../stores/index.ts'
import { Stick } from './Radio.tsx'
import { About, Said, SetupPage, useOptionName, usePulses } from './parts.tsx'

/** What was answered is of this aircraft with these surfaces: another begins anew. */
export default function Surfaces() {
  const vehicle = useSelectedKey() ?? '', surfaces = surfacesOf(useParams())
  return <Checks key={`${vehicle} ${surfaces.map((s) => `${s.servo}${s.kind}${s.side ?? ''}`).join(' ')}`} />
}
function Checks() {
  const params = useParams(), surfaces = surfacesOf(params), checks = checksOf(surfaces), name = useOptionName()
  const [at, setAt] = useState<string>(), [answers, setAnswers] = useState<Readonly<Record<string, boolean>>>({})
  /** the sides of outputs whose function doesn't tell, as they are found out */
  const [known, setKnown] = useState<ReadonlyMap<number, 'left' | 'right'>>(new Map())
  const [picking, setPicking] = useState(false), [reversed, setReversed] = useState<{ step: string; servo: number; undid: boolean }>()
  const ins = usePulses('in', 16), outs = usePulses('out', 32), mode = useField('mode', ''), armed = useField('armed', false), roll = useField('roll', 0), pitch = useField('pitch', 0)
  if (checks.length === 0) return <SetupPage title="Check the control surfaces"><About>No output is set to a control surface. Choose their functions on Servo Output first.</About></SetupPage>
  const steps = checks.flatMap((c) => stepsOf(c, known)), n = Math.max(0, steps.findIndex((s) => s.id === at)), step = steps[n]!, { check } = step, sticks = sticksOf(params)
  const stick = (c: number) => (isReceived(ins[c - 1]) ? stickOf(params, c, ins[c - 1]!) : undefined)
  const tilt = check.mode === 'FBWA', percent = (v: number | undefined, plus: string, minus: string) => (v === undefined ? ['No signal', ''] : [`${Math.round(Math.abs(v) * 100)}%`, Math.abs(v) < 0.02 ? '' : v > 0 ? plus : minus])
  const degrees = (v: number, plus: string, minus: string) => [`${Math.round(Math.abs(v))}°`, Math.abs(v) < 1 ? '' : v > 0 ? plus : minus]
  const [what, now] = check.motion === 'roll' ? ['Roll stick', percent(stick(sticks.roll), 'right', 'left')] : check.motion === 'pitch' ? ['Pitch stick', percent(stick(sticks.pitch), 'back', 'forward')] : check.motion === 'yaw' ? ['Yaw stick', percent(stick(sticks.yaw), 'right', 'left')]
    : check.motion === 'tilt-roll' ? ['Roll', degrees(roll, 'right', 'left')] : check.motion === 'tilt-nose' ? ['Pitch', degrees(pitch, 'nose up', 'nose down')] : ['Flaps', ['', '']]

  /** A tilt says nothing until the same surfaces go the right way with their stick: what it waits for. */
  const waitsFor = (c: Check, given = answers) => checks.find((x) => x.motion === (c.motion === 'tilt-roll' ? 'roll' : c.motion === 'tilt-nose' ? 'pitch' : undefined) && steps.some((s) => s.check === x && given[s.id] !== true))
  const go = (id: string | undefined) => {
    setPicking(false)
    setAt(id)
  }
  /** Forgets the answers. What was reversed stays so. */
  const startOver = () => {
    setAnswers({})
    setKnown(new Map())
    setReversed(undefined)
    go(undefined)
  }
  const last = reversed?.step === step.id ? reversed : undefined
  const yes = () => {
    const next = { ...answers, [step.id]: true }, open = (s: Step) => next[s.id] !== true && !waitsFor(s.check, next)
    setAnswers(next)
    // it went right after this output was reversed, so it is the one it is on
    if (last && step.side) setKnown(new Map([...known, [last.servo, step.side]]))
    go((steps.slice(n + 1).find(open) ?? steps.find(open) ?? step).id)
  }
  /** Another answer about the output no longer holds. One of two that may be on it does: it is this surface's, or it is put back. */
  const onReversed = (servo: number, back?: number) => {
    const gone = steps.filter((s) => s.id !== step.id && s.servos.includes(servo) && !(s.check === check && s.servos.length > 1))
    setAnswers({ ...Object.fromEntries(Object.entries(answers).filter(([id]) => !gone.some((s) => s.id === id))), [step.id]: false })
    if (back !== undefined && step.side) setKnown(new Map([...known, [back, step.side === 'left' ? 'right' : 'left']]))
    setReversed({ step: step.id, servo, undid: gone.some((s) => answers[s.id] && s.check.canReverse && s.check !== check) })
    setPicking(false)
  }
  // it was one of two, and this surface did not change: it is the other
  const instead = last && step.servos.length === 2 ? step.servos.find((s) => s !== last.servo) : undefined
  const param = (servo: number) => `SERVO${servo}_REVERSED`
  const fixed = step.shared && step.side === 'left', many = step.servos.length > 2
  // of two it may be on, the left one is tried on the first: with the wrong one reversed, the next No takes the other
  const guess = step.side === 'left' ? step.servos[0]! : step.servos.at(-1)!
  /** One thing at most is said under the buttons. */
  const note = (): ReactNode => {
    if (steps.every((s) => answers[s.id] === true)) return <Said tone="good">Every surface goes the right way.</Said>
    if (answers[step.id] === true) return <Said tone="good">Checked.</Said>
    if (picking) return <About>Writes SERVOn_REVERSED at once.</About>
    if (tilt) return answers[step.id] === false && <About>The output is right. Check how the autopilot is mounted: AHRS_ORIENTATION.</About>
    if (fixed) return answers[step.id] === false && <About>Both ailerons are on Output {step.servos[0]}. Turn this one&apos;s linkage round.</About>
    if (last?.undid) return <Said tone="caution">Reversed. It was right with the other stick, so the two outputs may be swapped: see Servo Output.</Said>
    if (instead !== undefined) return <Said tone="caution">Reversed. If the other {step.kind} changed, press No again.</Said>
    return last && <Said tone="caution">Reversed. Move the stick again.</Said>
  }

  const list = (title: string, of: 'MANUAL' | 'FBWA') => <>
    <div className="hd"><span className="cap grow">{title}</span><Tag>{of}</Tag></div>
    {checks.map((c, i) => {
      const mine = steps.filter((s) => s.check === c), on = c === check, done = mine.every((s) => answers[s.id] === true), bad = mine.some((s) => answers[s.id] === false), wait = waitsFor(c)
      return c.mode === of && <button key={c.motion} type="button" className={cx('row', on && 'on')} aria-current={on ? 'step' : undefined} disabled={wait !== undefined} onClick={() => go((mine.find((s) => answers[s.id] !== true) ?? mine[0])?.id)}>
        <span className={cx('no n', done ? 'good' : bad && 'bad')}>{i + 1}</span><span className="col grow"><b>{c.action}</b><span className="s12 t2 el">{wait ? `After ${wait.action}` : c.expected}</span></span>
        {mine.length > 1 && !wait && <span className="dots" aria-hidden>{mine.map((s) => <i key={s.id} className={cx(answers[s.id] === true && 'good', answers[s.id] === false && 'bad', s === step && 'now')} />)}</span>}</button>
    })}
  </>
  const before = steps.slice(0, n).findLast((s) => !waitsFor(s.check)), wrongMode = mode.toUpperCase() !== check.mode
  const moves = check.motion === 'yaw' ? 'Yaw' : check.motion === 'roll' || check.motion === 'pitch' ? 'Roll' : undefined
  const reading = (label: string, value: string | number, unit = '', tone = '', key = label) => <Card key={key}><span className="cap el">{label}</span><span className={cx('big nw', tone)}>{value} <small className="t2">{unit}</small></span></Card>
  return (
    <SetupPage title="Check the control surfaces">
      {armed && <Said tone="bad">The vehicle is armed. Disarm it before you come near it.</Said>}
      <div className="two surf">
        <div className="col g8">
          <Card aria-label="The aircraft" className="view"><Plane surfaces={surfaces} step={step} />
            {!tilt ? <div className="sticks">{([[sticks.yaw, sticks.throttle, 'Yaw', 'Throttle'], [sticks.roll, sticks.pitch, 'Roll', 'Pitch']] as const).map(([x, y, a, b]) => <div key={a} className={cx(a === moves && 'on')}><Stick axes={[[x, a, false], [y, b, b === 'Pitch']].map(([c, label, flip]) => ({ name: label as string, value: ins[(c as number) - 1] ?? 0, min: 0, trim: 0, max: 0, falls: (params.get(`RC${c as number}_REVERSED`)?.value === 1) !== flip }))} /></div>)}</div>
              : <div className="sticks"><Behind roll={check.motion === 'tilt-roll' ? roll : 0} /></div>}
          </Card>
          <div className="readings">
            {reading(what, now[0] || '–', now[1])}
            {step.servos.slice(0, 4).map((s) => reading(`Output ${s}, ${name(`SERVO${s}_FUNCTION`, params.get(`SERVO${s}_FUNCTION`)!.value) ?? step.name}`, isReceived(outs[s - 1]) ? outs[s - 1]! : '–', 'µs', '', String(s)))}
            {reading('Mode', mode || '–', '', wrongMode ? 'yl' : '')}
          </div>
        </div>
        <div className="col g8">
          <div className="tb">{list('With the sticks', 'MANUAL')}{list('Tilting the aircraft', 'FBWA')}</div>
          <Card aria-label="Question" className="ask">
            <div className="fx g4 nav">
              {(picking || before) && <IconButton icon="left" iconSize={14} label="Back" onClick={() => go(picking ? step.id : before!.id)} />}
              <span className="cap grow">{n + 1} of {steps.length}</span>
              {Object.keys(answers).length > 0 && <LinkButton className="s12" data-tip="Clears the answers. Outputs that were reversed stay reversed." onClick={startOver}>Start Over</LinkButton>}
            </div>
            <span className="t2">{check.action}{check.motion === 'flaps' ? '.' : ' and hold it there.'}</span>
            {wrongMode && <span className="yl">Switch to {check.mode} first.</span>}
            <h3 className="h2">{picking ? `Which output is the ${step.name} on?` : step.question}</h3>
            <div className="answers">
              {picking ? step.servos.map((s) => <Reverse key={s} servo={s} onDone={onReversed}>{`Reverse Output ${s}`}</Reverse>) : <>
                <Button variant="primary" onClick={yes}>Yes</Button>
                {!check.canReverse || fixed ? <Button onClick={() => setAnswers({ ...answers, [step.id]: false })}>No</Button>
                  : instead !== undefined ? <Reverse key={instead} servo={instead} back={last!.servo} tip={`Puts ${param(last!.servo)} back and writes ${param(instead)}`} onDone={onReversed}>No, Reverse It</Reverse>
                    : many ? <Button onClick={() => setPicking(true)}>No, Reverse It</Button>
                      : <Reverse key={guess} servo={guess} tip={`Writes ${param(guess)}`} onDone={onReversed}>No, Reverse It</Reverse>}
              </>}
            </div>
            {note()}
            <ReadOut text={`${check.action}${check.motion === 'flaps' ? '' : ' and hold it there'}. ${wrongMode ? `Switch to ${check.mode} first. ` : ''}${step.question}`} />
          </Card>
        </div>
      </div>
    </SetupPage>
  )
}
/** On a phone, which lies on the wing while the hands are on the sticks. */
function ReadOut({ text }: { text: string }) {
  const touch = useTouch(), [on, setOn] = useSetting('Surfaces_ReadOut', false)
  useEffect(() => { if (touch && on) say(text, 'surfaces') }, [touch, on, text])
  return touch ? <Checkbox checked={on} onChange={setOn}>Read the questions out loud</Checkbox> : null
}
/** Turns an output round, by a press; and `back` again, which was the wrong one. */
function Reverse({ servo, back, tip, onDone, children }: { servo: number; back?: number; tip?: string; onDone(servo: number, back?: number): void; children: ReactNode }) {
  const p = useParamValue(`SERVO${servo}_REVERSED`), b = useParamValue(`SERVO${back ?? servo}_REVERSED`)
  const press = async () => {
    if (back !== undefined && !(await b.set(b.value === 1 ? 0 : 1))) return
    if (await p.set(p.value === 1 ? 0 : 1)) onDone(servo, back)
  }
  return <Button data-tip={tip} disabled={!p.param || p.writing || b.writing} onClick={() => void press()}>{children}</Button>
}
/** Where each is on the aircraft seen from above, of 640 by 454: its outline, the middle of the mark under it and its name's place. */
interface Shape { side: 'left' | 'right'; points: string; x: number; y: number; name: { text: string; x: number; y: number; anchor: 'middle' | 'start' | 'end' } }
const shapes: Record<SurfaceKind, Shape[]> = (() => {
  type Place = [x: number, y: number]
  const both = (noun: string, points: Place[], [x, y]: Place, [nx, ny]: Place, beside = false) => (['left', 'right'] as const).map((side): Shape => {
    const at = (v: number) => 320 + (side === 'left' ? -v : v)
    return { side, points: points.map(([a, b]) => `${at(a)},${b}`).join(' '), x: at(x), y, name: { text: `${side === 'left' ? 'Left' : 'Right'} ${noun}`, x: at(nx), y: ny, anchor: !beside ? 'middle' : side === 'left' ? 'end' : 'start' } }
  })
  const outer: Place[] = [[130, 182], [276, 176], [276, 196], [130, 204]], inner: Place[] = [[28, 186], [122, 182], [122, 204], [28, 208]], tail: Place[] = [[14, 368], [96, 362], [96, 380], [14, 386]]
  const wing = (noun: string) => both(noun, outer, [203, 222], [203, 138]), stern = (noun: string) => both(noun, tail, [62, 402], [112, 375], true)
  return {
    aileron: wing('aileron'), elevon: wing('elevon'), flaperon: wing('flaperon'), spoiler: both('spoiler', [[130, 154], [250, 154], [250, 166], [130, 166]], [190, 92], [190, 122]), flap: both('flap', inner, [75, 226], [78, 138]),
    elevator: stern('elevator'), vtail: stern('V-tail'), rudder: [{ side: 'right', points: '316,352 324,352 324,408 316,408', x: 320, y: 429, name: { text: 'Rudder', x: 320, y: 423, anchor: 'middle' } }],
  }
})()
const marks: Record<Way, { text: string; width: number; fill: string; arrow: string }> = {
  up: { text: 'UP', width: 50, fill: 'var(--cy)', arrow: 'M-4 2L0 -3L4 2' }, down: { text: 'DOWN', width: 72, fill: 'var(--t1)', arrow: 'M-4 -2L0 3L4 -2' }, right: { text: 'RIGHT', width: 72, fill: 'var(--cy)', arrow: 'M-2 -4L3 0L-2 4' },
  still: { text: 'CLOSED', width: 78, fill: 'var(--t1)', arrow: 'M-4 0H4' },
}
/** Only the surface that is asked about is marked. */
function Plane({ surfaces, step }: { surfaces: Surface[]; step: Step }) {
  const drawn = surfaces.flatMap((s) => shapes[s.kind].filter((p) => s.side === undefined || s.side === p.side).map((p) => ({ ...p, key: `${s.kind}${p.side}`, on: s.kind === step.kind && (step.side === undefined || p.side === step.side || p.name.text === 'Rudder') })))
  const unique = [...new Map(drawn.map((d) => [d.key, d])).values()].sort((a, b) => Number(a.on) - Number(b.on))
  return (
    <svg className="plane" viewBox="0 0 640 454" role="img" aria-label={`The aircraft from above: ${step.name} ${step.way === 'still' ? 'closed' : step.way}`}>
      <text x={320} y={14} textAnchor="middle" fontSize={10} fontWeight={600} letterSpacing=".06em" fill="var(--t2)">NOSE</text>
      <path d="M320 22C302 22 298 60 298 104V250L310 400H330L342 250V104C342 60 338 22 320 22Z M298 142L40 160V196L298 212Z M342 142L600 160V196L342 212Z M308 350L218 358V384L310 388Z M332 350L330 388L422 384V358Z" fill="var(--p4)" />
      {unique.map(({ key, on, points, x, y, name }) => {
        const mark = on ? marks[step.way] : undefined
        return (
          <g key={key}>
            <polygon points={points} fill={mark?.fill ?? 'var(--t3)'} opacity={mark ? 1 : 0.6} />
            <text x={name.x} y={name.y} textAnchor={name.anchor} fontSize={11} fontWeight={600} fill={mark ? 'var(--t1)' : 'var(--t2)'}>{name.text}</text>
            {mark && <g transform={`translate(${x - mark.width / 2} ${y})`}><rect width={mark.width} height={22} rx={3} fill={mark.fill} /><path d={mark.arrow} transform="translate(14 11)" fill="none" stroke="var(--on)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
              <text x={25} y={15} fontSize={11} fontWeight={700} letterSpacing=".05em" fill="var(--on)">{mark.text}</text></g>}
          </g>
        )
      })}
    </svg>
  )
}
const Behind = ({ roll }: { roll: number }) => (
  <div className="col g4" style={{ width: 130, alignItems: 'center' }}><svg viewBox="-60 -34 120 68" width={130} role="img" aria-label={`From behind, rolled ${Math.round(roll)} degrees`}><g transform={`rotate(${roll})`}><rect x={-54} y={-2} width={108} height={5} rx={2} fill="var(--t2)" /><circle r={8} fill="var(--t1)" /><rect x={-1.5} y={-26} width={3} height={20} fill="var(--t2)" /></g></svg><small className="t2">From behind</small></div>
)
