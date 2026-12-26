import { useEffect, useMemo, useState } from 'react'
import { aircraftBingo, bingoProfile, vehicleMission, type BatterySettings } from '@tgcs/core/lrh/aircraft.ts'
import { CHEMISTRIES, chemistryNames, type BatteryChemistry } from '@tgcs/core/lrh/battery.ts'
import type { BingoResult, BingoRow } from '@tgcs/core/lrh/bingo.ts'
import type { Pps } from '@tgcs/core/lrh/pps.ts'
import { editor, usePlan } from '../plan/context.ts'
import { Checkbox, EmptyState, NumberField, Select } from '../components/index.ts'
import { readField, readParam, useItems, useSelectedVehicle, useSetting } from '../stores/index.ts'
import { Stat } from './Live.tsx'
import type { LiveFlight } from './flight.ts'
import { css } from '../theme/tokens.ts'

const pct = (v: number) => (Number.isFinite(v) ? `${v.toFixed(0)}%` : '–')
const volts = (v: number) => (Number.isFinite(v) && v > 0 ? `${v.toFixed(1)} V` : '–')
const km = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1)} km` : '–')
const inRange = (v: number, low: number, high: number, otherwise: number) => (Number.isFinite(v) && v >= low && v <= high ? v : otherwise)

/** TP BingoPanel's banner. */
export function bingoBanner(r: BingoResult): { level: 'ok' | 'close' | 'short' | 'unknown' | 'mo'; text: string } {
  const mo = r.moMode ? 'MO MODE  ·  ' : ''
  if (r.problem) return { level: 'unknown', text: r.problem }
  const now = r.now
  if (now && now.status === 'below') return { level: 'short', text: `${mo}BELOW BINGO: ${pct(now.arrival)} left, ${pct(now.bingo)} needed to get home` }
  if (now && now.status === 'unreachable') return { level: 'short', text: `${mo}The wind is stronger than the airspeed: home is out of reach` }
  const p = r.pointOfNoReturn
  if (p) return { level: 'close', text: `${mo}Point of no return at ${p.label}: ${p.status === 'unreachable' ? 'the wind is stronger than the airspeed' : 'arrives below bingo'}` }
  if (r.moMode) return { level: 'mo', text: 'MO MODE: no reserve, no regrets' }
  const last = r.rows.at(-1)
  return last ? { level: 'ok', text: `Every waypoint stays above bingo; ${pct(last.arrival)} left at ${last.label}` } : { level: 'unknown', text: 'The mission has no waypoints' }
}
const statusText = (row: BingoRow, none: BingoRow | undefined): string => {
  if (row === none) return `POINT OF NO RETURN: ${row.status === 'unreachable' ? 'wind stronger than airspeed' : 'below bingo'}`
  return row.status === 'below' ? 'Below bingo' : row.status === 'close' ? 'Close to bingo' : row.status === 'unreachable' ? 'Wind stronger than airspeed' : ''
}
export function useMargin(): [number, (v: number) => void] {
  const [margin, set] = useSetting('lrh_bingo_margin', 20)
  return [inRange(margin, 0, 50, 20), set]
}

/** The battery to turn for home with, at each waypoint. TP Controls/PPS/BingoPanel.cs and LRHDashboard.cs UpdateBingo. */
export function Bingo({ pps, live }: { pps: Pps | undefined; live: LiveFlight }) {
  const [margin, setMargin] = useMargin()
  const [chemistryText, setChemistry] = useSetting<string>('lrh_batt_chemistry', 'LiIon')
  const [cellsText, setCells] = useSetting('lrh_batt_cells', 0)
  const [parallelText, setParallel] = useSetting('lrh_batt_parallel', 1)
  const [mohmText, setMohm] = useSetting('lrh_batt_cell_mohm', 8)
  const [liveR, setLiveR] = useSetting('lrh_batt_live_r', false)
  const chemistry = CHEMISTRIES.find((c) => c === chemistryText) ?? 'LiIon'
  const cells = inRange(cellsText, 2, 24, 0), parallel = inRange(parallelText, 1, 12, 1), cellMilliohm = inRange(mohmText, 0, 200, 8)
  const vehicle = useSelectedVehicle()
  const known = useItems(0)
  const plan = usePlan()
  const ardupilot = vehicle?.firmware !== undefined && vehicle.firmware !== 'PX4'
  const mission = useMemo(() => {
    const home = vehicle && readField<{ lat: number; lng: number; alt: number }>('HomeLocation', vehicle.key)
    const own = vehicle ? vehicleMission(known.map((k) => k.item), ardupilot, home) : undefined
    if (own) return { source: 'Vehicle mission' as const, mission: own, profile: bingoProfile(own) }
    const items = editor.items(0)
    if (!items.length) return undefined
    const planned = { home: editor.home, items }
    return { source: 'PLAN screen' as const, mission: planned, profile: bingoProfile(planned) }
    // plan: a new object with every change of the plan
  }, [vehicle, known, ardupilot, plan])
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick((i) => i + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const bingo = useMemo(() => {
    if (!pps || !mission) return undefined
    const battery: BatterySettings = { chemistry, cells, parallel, cellMilliohm, liveResistance: liveR }
    const n = (name: string) => (vehicle ? readField(name, vehicle.key) : undefined) ?? 0
    const isOwn = mission.source === 'Vehicle mission'
    const at = live.connected && (n('lat') !== 0 || n('lng') !== 0) ? {
      lat: n('lat'), lng: n('lng'), altasl: n('altasl'), volts: n('battery_voltage'), watts: n('watts'), usedMah: n('battery_usedmah'),
      usedWh: n('battery_usedwh') > 0 ? n('battery_usedwh') : (n('battery_usedmah') / 1000) * n('battery_voltage'), wpno: n('wpno'), windSpeed: n('wind_vel'), windFrom: n('wind_dir'),
    } : undefined
    return aircraftBingo({ pps, ...mission, ardupilot: isOwn && ardupilot, margin, battery, param: (name) => (vehicle ? readParam(name, vehicle.key)?.value : undefined), live: at, resistance: { ohm: live.resistance.ohm, steps: live.resistance.steps.length } })
    // tick: the aircraft's values are read each second
  }, [pps, mission, chemistry, cells, parallel, cellMilliohm, liveR, margin, vehicle, ardupilot, live, tick])
  const r = bingo?.result
  const banner = r && bingoBanner(r)
  return (
    <div className="lrh">
      <div className="fx g12" style={{ flexWrap: 'wrap' }}>
        <label className="fx g8 s12">Margin<NumberField small aria-label="Margin" value={margin} min={0} max={50} step={1} decimals={0} unit="%" width={96} onChange={setMargin} /></label>
        {margin === 0 && <span className="bb" style={{ color: css('banner.special') }}>MO MODE</span>}
        <span className="s12">Battery</span>
        <Select small label="Chemistry" width={100} value={chemistry} options={CHEMISTRIES.map((value) => ({ value, label: chemistryNames[value] }))} onChange={(c: BatteryChemistry) => setChemistry(c)} />
        <Select small label="Cells in series" width={84} value={cells} options={[{ value: 0, label: 'Auto' }, ...Array.from({ length: 23 }, (_, i) => ({ value: i + 2, label: `${i + 2}S` }))]} onChange={setCells} />
        <Select small label="Cells in parallel" width={76} value={parallel} options={Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1}P` }))} onChange={setParallel} />
        <label className="fx g8 s12">IR<NumberField small aria-label="Resistance of a cell" value={cellMilliohm} min={0} max={200} step={0.5} decimals={1} unit="mΩ/cell" width={130} disabled={liveR} onChange={setMohm} /></label>
        <Checkbox small checked={liveR} onChange={setLiveR} tip="Use the resistance that steps of the throttle show">Live pack resistance</Checkbox>
      </div>
      {!pps ? <EmptyState icon="batt" title="No PPS export loaded">Load a PPS export to see the bingo battery level at each waypoint.</EmptyState>
        : !r || !banner ? <EmptyState icon="plan" title="No mission">No mission: plan one on the PLAN screen, or connect to a vehicle with one.</EmptyState> : (
          <>
            <p className="s12 t2">{bingo.details}</p>
            <div className="lrh-stats" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
              <Stat name="Battery now">{r.now ? `${pct(r.now.arrival)} · ${volts(r.now.arrivalVolts)}` : '–'}</Stat>
              <Stat name="Bingo from here">{r.now ? `${pct(r.now.bingo)} · ${volts(r.now.bingoVolts)}` : '–'}</Stat>
              <Stat name="Slack">{r.now ? pct(r.now.slack) : '–'}</Stat>
              <Stat name="Range home (still air)">{km(r.rangeHomeKm)}</Stat>
              <Stat name="Point of no return">{r.problem ? '–' : r.pointOfNoReturn?.label ?? 'None'}</Stat>
            </div>
            <div className={`lrh-banner ${banner.level}`} role="status">{banner.text}</div>
            <div className="lrh-table">
              <table className="s13 n">
                <thead><tr>{['Waypoint', 'Along route', 'From home', 'Arrival', 'Arrival V', 'Bingo', 'Bingo V', 'Slack'].map((h) => <th key={h} scope="col">{h}</th>)}<th className="l" scope="col">Status</th></tr></thead>
                <tbody>{r.rows.map((row, i) => (
                  <tr key={i} className={row.status === 'passed' ? 't3' : row.status === 'below' || row.status === 'unreachable' ? 'rd' : row.status === 'close' ? 'yl' : ''}>
                    <td>{row.label}</td><td>{km(row.alongKm)}</td><td>{km(row.homeKm)}</td><td>{row.status === 'passed' ? 'passed' : pct(row.arrival)}</td><td>{row.status === 'passed' ? '' : volts(row.arrivalVolts)}</td>
                    <td>{pct(row.bingo)}</td><td>{volts(row.bingoVolts)}</td><td>{row.status === 'passed' ? '' : pct(row.slack)}</td><td className="l">{statusText(row, r.pointOfNoReturn)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
    </div>
  )
}
