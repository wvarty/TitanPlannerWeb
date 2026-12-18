import './gauges.css'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { prompt } from '../../components/index.ts'
import { fastRef, readField, useSelectedKey, useSetting, useUnits } from '../../stores/index.ts'
import { altitudeScale, angleOf, arrange, climbScale, headingScale, speedScale, turn, type Scale } from './model.ts'

const names = ['airspeed', 'groundspeed', 'verticalspeed', 'alt', 'targetalt', 'yaw', 'nav_bearing'] as const
type Values = Record<(typeof names)[number], number>
/** Twenty times a second, from the fast state where it has them. */
function useValues(): Values | undefined {
  const vehicle = useSelectedKey()
  const [values, setValues] = useState<Values>()
  useEffect(() => {
    const read = () => {
      const fast = vehicle === undefined ? undefined : (fastRef(vehicle).current as unknown as Record<string, number> | undefined)
      setValues(vehicle === undefined ? undefined : Object.fromEntries(names.map((n) => [n, fast?.[n] ?? readField(n, vehicle) ?? 0])) as Values)
    }
    read()
    const timer = setInterval(read, 50)
    return () => clearInterval(timer)
  }, [vehicle])
  return values
}
const R = 100
const at = (deg: number, r: number) => `${(Math.sin((deg * Math.PI) / 180) * r).toFixed(1)} ${(-Math.cos((deg * Math.PI) / 180) * r).toFixed(1)}`
const compass: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
interface Hand { value: number; color: string; length: number; width: number; /** what it points to, not at */ bug?: boolean }

function Dial({ name, scale, hands, text, unit, mark = (v) => String(Number(v.toPrecision(4))), tip, onDoubleClick }: { name: string; scale: Scale; hands: readonly Hand[]; text: string; unit: string; mark?: (v: number) => string; tip?: string; onDoubleClick?: () => void }) {
  const round = scale.sweep === 360, count = Math.round((scale.max - scale.min) / scale.major)
  const marks: ReactNode[] = []
  for (let i = 0; i <= count - (round ? 1 : 0); i++) {
    const v = scale.min + i * scale.major, a = angleOf(scale, v)
    marks.push(<path key={i} d={`M${at(a, R - 6)}L${at(a, R - 18)}`} strokeWidth={3} />)
    marks.push(<text key={`t${i}`} transform={`translate(${at(a, R - 31)})`} y={5}>{mark(v)}</text>)
    for (let j = 1; j < 5 && i < count; j++) marks.push(<path key={`${i}.${j}`} d={`M${at(angleOf(scale, v + (j * scale.major) / 5), R - 6)}L${at(angleOf(scale, v + (j * scale.major) / 5), R - 12)}`} strokeWidth={1.5} />)
  }
  return (
    <figure className="dial" aria-label={`${name}: ${text} ${unit}`} role="img" data-tip={tip} onDoubleClick={onDoubleClick}>
      <svg viewBox="-104 -104 208 208" aria-hidden="true">
        <circle r={R} className="face" />
        <g className="marks">{marks}</g>
        <text className="reading" y={40}>{text}</text>
        <text className="unit" y={54}>{unit}</text>
        {hands.map((h, i) => (
          <g key={i} transform={`rotate(${angleOf(scale, h.value).toFixed(2)})`} style={{ color: h.color }}>
            {h.bug ? <path d={`M0 ${-(R - 17)}l-7 -13h14z`} fill="currentColor" /> : <path d={`M0 12L0 ${-h.length}`} stroke="currentColor" strokeWidth={h.width} strokeLinecap="round" />}
          </g>
        ))}
        <circle r={7} className="hub" />
      </svg>
      <figcaption>{name}</figcaption>
    </figure>
  )
}

/** The Gauges tab. */
export default function Gauges() {
  const v = useValues(), units = useUnits()
  const [max, setMax] = useSetting('GspeedMAX', 60)
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 600, height: 450 })
  useLayoutEffect(() => {
    const el = box.current!
    const measure = () => el.clientHeight && setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const o = new ResizeObserver(measure)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const { columns, climb } = arrange(size.width, size.height)
  const speed = units.speed.multiplier
  const air = (v?.airspeed ?? 0) * speed, ground = (v?.groundspeed ?? 0) * speed, rise = (v?.verticalspeed ?? 0) * speed
  const alt = (v?.alt ?? 0) * units.alt.multiplier, target = (v?.targetalt ?? 0) * units.alt.multiplier
  const say = (x: number, places = 0) => (v ? (Object.is(Number(x.toFixed(places)), -0) ? 0 : x).toFixed(places) : '–')
  const setMaximum = async () => {
    const answer = await prompt({ title: 'Max Speed', label: `Enter Max Speed (${units.speed.name})`, value: String(max), check: (t: string) => (Number(t) > 0 && Number(t) <= 10000 ? undefined : 'A number over 0') })
    if (answer !== null) setMax(Number(answer))
  }
  return (
    <div className="gauges grow" ref={box} style={{ gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`, '--rows': columns === 2 ? 2 : 1 } as CSSProperties}>
      <Dial
        name="Speed" scale={speedScale(max > 0 ? max : 60)} text={say(air)} unit={units.speed.name} tip="Airspeed, and ground speed as the thin hand. Double click me to change Max" onDoubleClick={() => void setMaximum()}
        hands={[{ value: ground, color: 'var(--t2)', length: 62, width: 3 }, { value: air, color: 'var(--mg)', length: 76, width: 5 }]}
      />
      <Dial
        name="Altitude" scale={altitudeScale} text={say(alt)} unit={units.alt.name} tip="The long hand is hundreds, the short one thousands; the mark is the target"
        hands={[{ value: turn(target / 100, 10), color: 'var(--vi)', length: 0, width: 0, bug: true }, { value: turn(alt / 1000, 10), color: 'var(--t2)', length: 42, width: 6 }, { value: turn(alt / 100, 10), color: 'var(--cy)', length: 76, width: 4 }]}
      />
      {climb && <Dial name="Vertical Speed" scale={climbScale(speed)} text={say(rise, 1)} unit={units.speed.name} hands={[{ value: rise, color: 'var(--yl)', length: 76, width: 5 }]} />}
      <Dial
        name="Heading" scale={headingScale} text={`${say(turn(v?.yaw ?? 0, 360))}°`} unit="" mark={(d) => compass[d] ?? String(d / 10)} tip="The mark is the bearing it is navigating to"
        hands={[{ value: turn(v?.nav_bearing ?? 0, 360), color: 'var(--mg)', length: 0, width: 0, bug: true }, { value: turn(v?.yaw ?? 0, 360), color: 'var(--vi)', length: 76, width: 5 }]}
      />
    </div>
  )
}
