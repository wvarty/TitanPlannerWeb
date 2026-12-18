/** TP ConfigHWRangeFinder.cs and its Layout. */
import { useState } from 'react'
import { Card, Select } from '../../../components/index.ts'
import { useMeta } from '../../../params/index.ts'
import { useField, useParams, useSelectedKey, useUnits } from '../../../stores/index.ts'
import { ParamRow, SetupPage, writeAll } from '../mandatory/parts.tsx'
import { Choose, has, hiddenText, Missing, NeedsReboot, Reading, Readings, useHidden, useWhole } from './parts.tsx'
import { nameOf } from './slots.ts'

const ANALOG = 1, MAVLINK = 10, MAXBOTIX_SERIAL = 13, TERARANGER = 14, DRONECAN = 24, ECHO = 30
const PULSE = [5, 22], I2C = [2, 3, 7, TERARANGER, 15, 16, 21, 25, 28, 40, 46, 48], CAN = [33, 34, 38, 39, 44]
const SERIAL = [8, 11, 12, MAXBOTIX_SERIAL, 17, 18, 19, 20, 23, 26, 27, 29, 31, 35, 37, 41, 42, 43, 45, 47]
const KNOWN = new Set([ANALOG, MAVLINK, DRONECAN, ECHO, 6, 9, 32, 36, 100, ...PULSE, ...I2C, ...SERIAL, ...CAN])
const EVERY = ['PIN', 'STOP_PIN', 'FUNCTION', 'SCALING', 'OFFSET', 'RMETRIC', 'ADDR', 'RECV_ID', 'SNR_MIN', 'MIN', 'MIN_CM', 'MAX', 'MAX_CM', 'PWRRNG', 'ORIENT', 'GNDCLR', 'GNDCLEAR', 'POS_X', 'POS_Y', 'POS_Z', 'WSP_MAVG', 'WSP_MEDF', 'WSP_FRQ', 'WSP_AVG', 'WSP_THR', 'WSP_BAUD']

function Distance({ n }: { n: number }) {
  const { alt } = useUnits()
  const own = useField(`rangefinder${n}`, 0), down = useField('sonarrange', 0), volts = useField('sonarvoltage', 0)
  // whole centimeters from the vehicle: TP turned them into whole meters on the way (P-FIX-04)
  const meters = own > 0 ? own / 100 : n === 1 ? down : 0
  return (
    <Readings>
      <Reading name="Distance" unit={meters > 0 ? alt.name : undefined}>{meters > 0 ? (meters * alt.multiplier).toFixed(2) : '–'}</Reading>
      {n === 1 && volts > 0 && <Reading name="Voltage" unit="V">{volts.toFixed(2)}</Reading>}
    </Readings>
  )
}

export default function RangeFinder() {
  const vehicle = useSelectedKey(), params = useParams(), meta = useMeta()
  const found = params.has('RNGFND_TYPE') ? ['RNGFND_'] : ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A'].map((n) => `RNGFND${n}_`).filter((p) => params.has(`${p}TYPE`))
  const [chosen, setChosen] = useState(''), prefix = found.includes(chosen) ? chosen : found[0] ?? 'RNGFND1_'
  const type = useWhole(`${prefix}TYPE`), on = type > 0, of = (...n: string[]) => n.map((x) => prefix + x)
  const hidden = useHidden(on, of(...EVERY))
  if (found.length === 0) return <SetupPage title="Range Finder"><Missing>This vehicle's firmware has no range finder.</Missing></SetupPage>
  const at = (...types: number[]) => on && (types.includes(type) || !KNOWN.has(type))
  const name = (p: string) => p === 'RNGFND_' ? 'Range finder 1' : `Range finder ${p.slice(6, -1).replace('A', '10')}`
  const others = [...params.keys()].filter((n) => n.startsWith(prefix) && !['TYPE', 'LANDING', 'FILT', ...EVERY].includes(n.slice(prefix.length))).sort()
  const typed = async (v: number) => {
    // TP CMB_sonartype: what a TeraRanger measures
    if (v !== TERARANGER) return
    const [least, most] = [nameOf(params, ...of('MIN', 'MIN_CM')), nameOf(params, ...of('MAX', 'MAX_CM'))]
    await writeAll([...(least ? [{ name: least, value: least.endsWith('_CM') ? 20 : 0.2 }] : []), ...(most ? [{ name: most, value: most.endsWith('_CM') ? 1400 : 14 }] : [])], vehicle)
  }
  const reach = (n: string) => nameOf(params, ...of(n, `${n}_CM`))?.endsWith('_CM') ? { unit: 'cm', step: 5 } : { unit: 'm', step: 0.05, decimals: 2 }
  return (
    <SetupPage title="Range Finder" actions={found.length > 1 && <><span className="grow" /><Select label="Range finder" width={170} value={prefix} onChange={setChosen} options={found.map((p) => ({ value: p, label: name(p) }))} /></>}>
      <div className="opt-page col g12" key={prefix}>
        <div className="cards">
          <Card title="Sensor">
            {on && <Distance n={prefix === 'RNGFND_' ? 1 : found.length && Number(prefix.slice(6, -1).replace('A', '10'))} />}
            <Choose title="Type" of={of('TYPE')} onWritten={(v) => void typed(v)} />
            {hidden && <p className="about">{hiddenText(hidden)}</p>}
            {at(...PULSE, ANALOG, ECHO) && <Choose title="Pin" of={of('PIN')} />}
            {at(...PULSE, ECHO) && <Choose title="Trigger pin" of={of('STOP_PIN')} />}
            {at(ANALOG) && <Choose title="From voltage to distance" of={of('FUNCTION')} />}
            {at(...PULSE, ANALOG, MAXBOTIX_SERIAL) && <ParamRow title="Scale" of={of('SCALING')} step={0.1} decimals={3} />}
            {at(...PULSE, ANALOG) && <ParamRow title="Offset" of={of('OFFSET')} step={0.1} decimals={3} />}
            {at(ANALOG) && <ParamRow title="Its output follows the supply voltage" of={of('RMETRIC')} tick />}
            {at(...I2C, DRONECAN, MAVLINK) && <ParamRow title="Address" of={of('ADDR')} min={0} max={127} step={1} />}
            {at(...CAN) && <ParamRow title="CAN ID" of={of('RECV_ID')} min={0} max={65535} step={1} />}
            {at(...CAN) && <ParamRow title="Weakest signal it takes" of={of('SNR_MIN')} min={0} max={65535} step={1} />}
            {on && <ParamRow title="Nearest it can measure" of={of('MIN', 'MIN_CM')} {...reach('MIN')} />}
            {on && <ParamRow title="Farthest it can measure" of={of('MAX', 'MAX_CM')} {...reach('MAX')} />}
            {at(...PULSE) && <ParamRow title="Rest it above" of={of('PWRRNG')} unit="m" min={0} max={127} step={1} />}
            {on && others.map((n) => <ParamRow key={n} title={meta(n)?.humanName || n} of={n} />)}
          </Card>
          {on && (
            <Card title="On the vehicle">
              {prefix === 'RNGFND_' || has(params, 'RNGFND_LANDING') ? <ParamRow title="Use it for landing" of="RNGFND_LANDING" tick /> : null}
              <Choose title="Points" of={of('ORIENT')} />
              <ParamRow title="Reads when landed" of={of('GNDCLR', 'GNDCLEAR')} {...(params.has(`${prefix}GNDCLR`) ? { unit: 'm', step: 0.01, decimals: 2 } : { unit: 'cm', step: 1 })} />
              <ParamRow title="Position, ahead" of={of('POS_X')} unit="m" step={0.01} decimals={2} />
              <ParamRow title="Position, right" of={of('POS_Y')} unit="m" step={0.01} decimals={2} />
              <ParamRow title="Position, down" of={of('POS_Z')} unit="m" step={0.01} decimals={2} />
            </Card>
          )}
        </div>
        <NeedsReboot names={(n) => n.startsWith(prefix)} always={of('TYPE')}>The flight controller only looks for the sensor as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
