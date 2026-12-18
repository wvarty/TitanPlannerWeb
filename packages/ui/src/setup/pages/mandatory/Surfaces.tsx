/** The Control Surfaces check of spec/docs/06-screens.md. It sends nothing but SERVOn_REVERSED, by a press. */
import { useState } from 'react'
import { isReceived, sticksOf } from '@tpn/core/setup/channels.ts'
import { checksOf, stickOf, surfacesOf, wayOf, type Motion, type Surface, type SurfaceKind, type Way } from '@tpn/core/setup/surfaces.ts'
import { Button, Card, cx, Tag } from '../../../components/index.ts'
import { useParamValue } from '../../../params/index.ts'
import { useField, useParams, useSelectedKey } from '../../../stores/index.ts'
import { Stick } from './Radio.tsx'
import { About, Said, SetupPage, useOptionName, usePulses } from './parts.tsx'

/** What was answered is of this aircraft with these surfaces: another begins anew. */
export default function Surfaces() {
  const vehicle = useSelectedKey() ?? '', surfaces = surfacesOf(useParams())
  return <Checks key={`${vehicle} ${surfaces.map((s) => `${s.servo}${s.kind}${s.side ?? ''}`).join(' ')}`} />
}
function Checks() {
  const params = useParams(), surfaces = surfacesOf(params), checks = checksOf(surfaces), name = useOptionName()
  const [at, setAt] = useState(0), [answers, setAnswers] = useState<Partial<Record<Motion, boolean>>>({})
  const ins = usePulses('in', 16), outs = usePulses('out', 32), mode = useField('mode', ''), armed = useField('armed', false), roll = useField('roll', 0), pitch = useField('pitch', 0)
  if (checks.length === 0) return <SetupPage title="Check the control surfaces"><About>No output is set to a control surface. Choose their functions on Servo Output first.</About></SetupPage>
  const n = Math.min(at, checks.length - 1), check = checks[n]!, sticks = sticksOf(params)
  const stick = (c: number) => (isReceived(ins[c - 1]) ? stickOf(params, c, ins[c - 1]!) : undefined)
  const tilt = check.mode === 'FBWA', percent = (v: number | undefined, plus: string, minus: string) => (v === undefined ? ['No signal', ''] : [`${Math.round(Math.abs(v) * 100)}%`, Math.abs(v) < 0.02 ? '' : v > 0 ? plus : minus])
  const degrees = (v: number, plus: string, minus: string) => [`${Math.round(Math.abs(v))}°`, Math.abs(v) < 1 ? '' : v > 0 ? plus : minus]
  const [what, now] = check.motion === 'roll' ? ['Roll stick', percent(stick(sticks.roll), 'right', 'left')] : check.motion === 'pitch' ? ['Pitch stick', percent(stick(sticks.pitch), 'back', 'forward')] : check.motion === 'yaw' ? ['Yaw stick', percent(stick(sticks.yaw), 'right', 'left')]
    : check.motion === 'tilt-roll' ? ['Roll', degrees(roll, 'right', 'left')] : check.motion === 'tilt-nose' ? ['Pitch', degrees(pitch, 'nose up', 'nose down')] : ['Flaps', ['', '']]
  const answer = (yes: boolean) => { setAnswers({ ...answers, [check.motion]: yes }); if (yes && n < checks.length - 1) setAt(n + 1) }
  const list = (title: string, of: 'MANUAL' | 'FBWA') => <>
    <div className="fx g8" style={{ padding: '8px 12px' }}><span className="cap grow">{title}</span><Tag>{of}</Tag></div>
    {checks.map((c, i) => c.mode === of && <button key={c.motion} type="button" className={cx('row', i === n && 'on')} style={{ height: 'auto', width: '100%', padding: '7px 12px', gap: 10, textAlign: 'left' }} aria-current={i === n ? 'step' : undefined} onClick={() => setAt(i)}>
      <Tag tone={answers[c.motion] === true ? 'good' : answers[c.motion] === false ? 'bad' : undefined}>{i + 1}</Tag><span className="col"><b>{c.action}</b><small className={i === n ? '' : 't2'}>{c.expected}</small></span></button>)}
  </>
  const pair = check.surfaces.some((s) => s.kind === 'elevon' || s.kind === 'vtail')
  return (
    <SetupPage title="Check the control surfaces" warning="Remove the propellers">
      {armed && <Said tone="bad">The vehicle is armed. Disarm it before you come near it.</Said>}
      <div className="two">
        <div className="col g12">
          <Card aria-label="The aircraft"><Plane surfaces={surfaces} motion={check.motion} />
            {!tilt ? <div className="fx g12">{([[sticks.yaw, sticks.throttle, 'Yaw', 'Throttle'], [sticks.roll, sticks.pitch, 'Roll', 'Pitch']] as const).map(([x, y, a, b]) => <div key={a} style={{ width: 92 }}><Stick axes={[[x, a, false], [y, b, b === 'Pitch']].map(([c, label, flip]) => ({ name: label as string, value: ins[(c as number) - 1] ?? 0, min: 0, trim: 0, max: 0, falls: (params.get(`RC${c as number}_REVERSED`)?.value === 1) !== flip }))} /></div>)}</div>
              : <Behind roll={check.motion === 'tilt-roll' ? roll : 0} />}
          </Card>
          <div className="fx g8 wrap">
            <Card className="grow" style={{ minWidth: 150 }}><span className="cap">{what}</span><span className="big">{now[0] || '–'} <small className="t2" style={{ fontSize: 13 }}>{now[1]}</small></span></Card>
            {check.surfaces.slice(0, 4).map((s) => <Card key={s.servo} className="grow" style={{ minWidth: 150 }}><span className="cap">Output {s.servo}, {name(`SERVO${s.servo}_FUNCTION`, params.get(`SERVO${s.servo}_FUNCTION`)!.value) ?? s.name}</span><span className="big">{isReceived(outs[s.servo - 1]) ? outs[s.servo - 1] : '–'} <small className="t2" style={{ fontSize: 13 }}>µs</small></span></Card>)}
            <Card className="grow" style={{ minWidth: 150 }}><span className="cap">Mode</span><span className="big">{mode || '–'}</span></Card>
          </div>
        </div>
        <div className="col g12">
          <div className="tb">{list('With the sticks', 'MANUAL')}{list('Tilting the aircraft', 'FBWA')}</div>
          <Card aria-label="Question">
            <span className="cap">{n + 1} of {checks.length}</span>
            <span className="t2">{check.action} and hold it there.{mode.toUpperCase() !== check.mode && ` This is checked in ${check.mode}: change the mode at the top.`}</span>
            <h3 className="n" style={{ fontSize: 16 }}>{check.question}</h3>
            <div className="fx g8 wrap"><Button variant="primary" onClick={() => answer(true)}>Yes</Button>
              {check.canReverse ? check.surfaces.map((s) => <Reverse key={s.servo} s={s} onDone={() => setAnswers({ ...answers, [check.motion]: false })} />) : <Button onClick={() => answer(false)}>No</Button>}</div>
            {answers[check.motion] === true && <Said tone="good">Checked.</Said>}
            <About>{!check.canReverse ? 'The sticks moved it the right way. If this is wrong, the autopilot is mounted another way round than it is set.' : `Reversing writes ${check.surfaces.map((s) => `SERVO${s.servo}_REVERSED`).join(' or ')} at once. Then move the stick again.`}
              {check.canReverse && pair && ' If the same two go the right way with one stick and the wrong way with the other, their outputs are swapped: change their functions on Servo Output.'}</About>
            {Object.values(answers).filter(Boolean).length === checks.length && <Said tone="good">Every surface goes the right way.</Said>}
          </Card>
        </div>
      </div>
    </SetupPage>
  )
}
function Reverse({ s, onDone }: { s: Surface; onDone(): void }) {
  const p = useParamValue(`SERVO${s.servo}_REVERSED`)
  return <Button disabled={!p.param || p.writing} onClick={() => void p.set(p.value === 1 ? 0 : 1).then((ok) => ok && onDone())}>No, Reverse Output {s.servo}</Button>
}
/** Where each is on the aircraft seen from above: x to the left or right of the middle, of 640 by 430. */
const shapes: Record<SurfaceKind, { side: 'left' | 'right'; points: string; x: number; y: number }[]> = (() => {
  const both = (points: [number, number][], x: number, y: number) => (['left', 'right'] as const).map((side) => ({ side, points: points.map(([a, b]) => `${320 + (side === 'left' ? -a : a)},${b}`).join(' '), x: 320 + (side === 'left' ? -x : x), y }))
  const outer: [number, number][] = [[130, 182], [276, 176], [276, 196], [130, 204]], inner: [number, number][] = [[28, 186], [122, 182], [122, 204], [28, 208]], tail: [number, number][] = [[14, 368], [96, 362], [96, 380], [14, 386]]
  return { aileron: both(outer, 205, 226), elevon: both(outer, 205, 226), flaperon: both(outer, 205, 226), spoiler: both([[130, 150], [250, 148], [250, 162], [130, 164]], 190, 132), flap: both(inner, 76, 230), elevator: both(tail, 130, 374), vtail: both(tail, 130, 374), rudder: [{ side: 'right', points: '316,366 324,366 324,412 316,412', x: 320, y: 424 }] }
})()
function Plane({ surfaces, motion }: { surfaces: Surface[]; motion: Motion }) {
  const drawn = surfaces.flatMap((s) => shapes[s.kind].filter((p) => s.side === undefined || s.side === p.side).map((p) => ({ ...p, key: `${s.kind}${p.side}`, way: wayOf(s.kind, p.side, motion), kind: s.kind })))
  const unique = [...new Map(drawn.map((d) => [d.key, d])).values()].sort((a, b) => Number(a.way !== 'still') - Number(b.way !== 'still'))
  const color: Record<Way, string> = { up: 'var(--cy)', down: 'var(--t1)', right: 'var(--cy)', still: 'var(--t3)' }, mark: Record<Way, string> = { up: '▲ UP', down: '▼ DOWN', right: '▶ RIGHT', still: '' }
  return (
    <svg viewBox="0 0 640 440" width="100%" style={{ maxHeight: 420 }} role="img" aria-label={`The aircraft from above: ${unique.filter((u) => u.way !== 'still').map((u) => `${u.kind === 'rudder' ? '' : `${u.side} `}${u.kind} ${u.way}`).join(', ')}`}>
      <text x={320} y={14} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--t2)">NOSE</text>
      <path d="M320 22C302 22 298 60 298 104V250L310 400H330L342 250V104C342 60 338 22 320 22Z M298 142L40 160V196L298 212Z M342 142L600 160V196L342 212Z M308 350L218 358V384L310 388Z M332 350L422 358V384L330 388Z" fill="var(--p3)" />
      {unique.map((u) => <g key={u.key}><polygon points={u.points} fill={color[u.way]} opacity={u.way === 'still' ? 0.6 : 1} />{u.way !== 'still' && <text x={u.x} y={u.y + (u.kind === 'rudder' ? 12 : 8)} textAnchor="middle" fontSize={13} fontWeight={700} fill={color[u.way]}>{mark[u.way]}</text>}</g>)}
    </svg>
  )
}
const Behind = ({ roll }: { roll: number }) => (
  <div className="col g4" style={{ width: 130, alignItems: 'center' }}><svg viewBox="-60 -34 120 68" width={130} role="img" aria-label={`From behind, rolled ${Math.round(roll)} degrees`}><g transform={`rotate(${roll})`}><rect x={-54} y={-2} width={108} height={5} rx={2} fill="var(--t2)" /><circle r={8} fill="var(--t1)" /><rect x={-1.5} y={-26} width={3} height={20} fill="var(--t2)" /></g></svg><small className="t2">From behind</small></div>
)
