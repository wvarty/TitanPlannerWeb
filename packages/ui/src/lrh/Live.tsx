import { rangeVerdict, WINDOW } from '@tgcs/core/lrh/range.ts'
import { useField } from '../stores/index.ts'
import { axisOf, mean, type LiveFlight, type SeriesName } from './flight.ts'
import { css, type TokenName } from '../theme/tokens.ts'

interface Line { name: string; of: SeriesName; color: TokenName }
const charts: { title: string; unit: string; lines: Line[]; digits: number; span: number; fromZero: boolean }[] = [
  { title: 'Battery Voltage', unit: 'V', lines: [{ name: 'Voltage', of: 'volts', color: 'chartLine.voltage' }], digits: 2, span: 1, fromZero: false },
  { title: 'Current', unit: 'A', lines: [{ name: 'Current', of: 'amps', color: 'chartLine.current' }], digits: 1, span: 2, fromZero: true },
  { title: 'Power', unit: 'W', lines: [{ name: 'Power', of: 'watts', color: 'chartLine.power' }], digits: 0, span: 20, fromZero: true },
  { title: 'Range Left vs Distance to Home', unit: 'km', lines: [{ name: 'Range', of: 'range', color: 'chartLine.range' }, { name: 'Home', of: 'home', color: 'chartLine.home' }], digits: 1, span: 1, fromZero: true },
  { title: 'Efficiency', unit: 'Wh/km', lines: [{ name: 'Wh/km', of: 'whPerKm', color: 'chartLine.energy' }], digits: 2, span: 0.5, fromZero: true },
  { title: 'Efficiency', unit: 'mAh/km', lines: [{ name: 'mAh/km', of: 'mahPerKm', color: 'chartLine.charge' }], digits: 0, span: 20, fromZero: true },
  { title: 'MAVLink Packets', unit: '/s', lines: [{ name: 'Down', of: 'down', color: 'chartLine.down' }, { name: 'Up', of: 'up', color: 'chartLine.up' }], digits: 0, span: 10, fromZero: true },
  { title: 'Radio RSSI', unit: '', lines: [{ name: 'Local', of: 'rssi', color: 'chartLine.local' }, { name: 'Remote', of: 'remrssi', color: 'chartLine.remote' }], digits: 0, span: 20, fromZero: true },
]
const W = 300, H = 84
const text = (v: number | undefined, digits: number) => (v !== undefined && Number.isFinite(v) ? v.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–')

/** TP LRHDashboard.cs "Live", with TrendChart.cs's charts. */
export function Live({ live, mo }: { live: LiveFlight; mo: boolean }) {
  const e = live.estimate
  const verdict = rangeVerdict(e)
  const mode = useField('mode', ''), armed = useField('armed', false), battery = useField('battery_remaining', 0), used = useField('battery_usedmah', 0)
  const on = live.connected
  const margin = e && e.rangeKm - e.homeKm
  return (
    <div className="lrh">
      <div className="lrh-head">
        <div className={`lrh-logo${mo ? ' mo' : ''}`} role="img" aria-label="Long Range Hooligans" />
        <div className="lrh-stats">
          <Stat name="Range left">{e ? `${text(e.rangeKm, 1)} km` : '–'}</Stat>
          <Stat name="Distance to home">{on ? `${text(live.points.home.at(-1)?.v, 1)} km` : '–'}</Stat>
          <Stat name="Margin">{margin === undefined || !Number.isFinite(margin) ? '–' : `${margin >= 0 ? '+' : ''}${text(margin, 1)} km`}</Stat>
          <Stat name="Time left">{e && Number.isFinite(e.minutesLeft) ? `${text(e.minutesLeft, 0)} min` : '–'}</Stat>
          <Stat name="Efficiency (60 s)">{e ? `${text(e.mahPerKm, 0)} mAh/km` : '–'}</Stat>
          <Stat name="Battery">{on ? `${battery.toFixed(0)}%` : '–'}</Stat>
          <Stat name="Used">{on ? `${text(used, 0)} mAh` : '–'}</Stat>
          <Stat name="Mode">{on ? `${mode} · ${armed ? 'Armed' : 'Disarmed'}` : '–'}</Stat>
        </div>
      </div>
      <div className={`lrh-banner ${verdict.level}`} role="status">{verdict.text}</div>
      <div className="lrh-charts">{charts.map((c) => <TrendChart key={c.title + c.unit} chart={c} live={live} />)}</div>
    </div>
  )
}
export const Stat = ({ name, children }: { name: string; children: React.ReactNode }) => <div><span className="s11 t2">{name}</span><span className="s20 n el" data-stat={name}>{children}</span></div>

function TrendChart({ chart: { title, unit, lines, digits, span, fromZero }, live }: { chart: (typeof charts)[number]; live: LiveFlight }) {
  const lists = lines.map((l) => live.points[l.of])
  const axis = axisOf(lists, span, fromZero)
  const first = lists[0]!
  const y = (v: number) => (axis ? H - ((v - axis[0]) / (axis[1] - axis[0])) * H : 0)
  const x = (t: number) => W - ((live.t - t) / WINDOW) * W
  const foot = title === 'MAVLink Packets'
    ? <span>Down {text(first.at(-1)?.v, 0)}/s · Up {text(lists[1]!.at(-1)?.v, 0)}/s · Link quality {live.connected ? live.quality.toFixed(0) : '–'}%</span>
    : <><span>Low {text(first.length ? Math.min(...first.map((p) => p.v)) : NaN, digits)}</span><span>Mean {text(mean(first), digits)}</span><span>High {text(first.length ? Math.max(...first.map((p) => p.v)) : NaN, digits)}</span></>
  return (
    <figure className="lrh-chart" style={{ margin: 0 }} aria-label={`${title} ${unit}`}>
      <div className="s12"><span className="b">{title}</span> <span className="t2 s11">{unit}</span></div>
      <div className="s11 t2 fx g12">{lines.map((l, i) => <span key={l.name}><i className="lrh-dot" style={{ background: css(l.color) }} />{l.name} <span className="s13 t1 n">{text(lists[i]!.at(-1)?.v, digits)}</span></span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={axis ? `The last ${WINDOW} seconds` : 'No data'}>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x2={W} y1={H * f} y2={H * f} stroke="var(--sep)" vectorEffect="non-scaling-stroke" />)}
        <line x1={W / 2} x2={W / 2} y2={H} stroke="var(--sep)" vectorEffect="non-scaling-stroke" />
        {axis && lists.map((list, i) => <polyline key={i} fill="none" style={{ stroke: css(lines[i]!.color) }} strokeWidth={1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" points={list.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')} />)}
      </svg>
      <div className="s11 t3 fx" style={{ justifyContent: 'space-between' }} aria-hidden="true"><span>−60 s</span><span>−30 s</span><span>now</span></div>
      <figcaption className="s11 t2 fx" style={{ justifyContent: 'space-between' }}>{axis ? foot : 'No data'}</figcaption>
    </figure>
  )
}
