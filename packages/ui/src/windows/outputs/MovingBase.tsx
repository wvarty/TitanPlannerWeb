import { Card, Checkbox, showError } from '../../components/index.ts'
import { link, readSetting, useField, useSelectedVehicle, useSetting, useSettingsFrom, useUnits } from '../../stores/index.ts'
import { GpsText } from './GpsText.tsx'
import { EndpointRows, endpointOf, hz, OutputBar, RateRow, Row, useOutput } from './parts.tsx'
import { useState } from 'react'

const prefix = 'MovingBase'
/** TP Controls/MovingBase.cs */
export default function MovingBase() {
  const state = useOutput('movingbase'), vehicle = useSelectedVehicle(), unit = useUnits().alt
  useSettingsFrom(prefix)
  const [rate, setRate] = useSetting(`${prefix}_rate`, '1hz')
  const [rally, setRally] = useState(false)
  const home = useField<{ lat: number; lng: number; alt: number } | undefined>('HomeLocation', undefined)
  const over = state.gps && home && (home.lat !== 0 || home.lng !== 0) ? (state.gps.alt - home.alt) * unit.multiplier : undefined
  // PLAN's Default Alt, meters
  const height = readSetting('TXT_DefaultAlt', 100)
  const set = (o: { rate?: number; rally?: boolean }) => (state.running ? link.call('output.set', { id: 'movingbase', height, ...o }) : Promise.resolve())
  return (
    <div className="col g8">
      <Card title="GPS of the base">
        <EndpointRows prefix={prefix} name="GPS on" baud={9600} disabled={state.running} />
        <RateRow value={rate} onChange={(r) => { setRate(r); void set({ rate: hz(r) }) }} />
        <Row name="GPS position"><GpsText gps={state.gps} /></Row>
        <Row name="Its height over home"><span className="n s14">{over === undefined ? '–' : `${over.toFixed(1)} ${unit.name}`}</span></Row>
      </Card>
      <Card>
        <Checkbox checked={rally} disabled={!vehicle} onChange={(on) => { set({ rally: on }).then(() => { setRally(on) }, (e: unknown) => showError('Moving Base', e)) }}>Take the first rally point along</Checkbox>
        <p className={`s12 ${rally ? 'yl' : 't3'}`}>Writes the vehicle’s rally points every 5 seconds: one, where the base is, {Math.round(height * unit.multiplier)} {unit.name} above home. Others it has are removed.</p>
      </Card>
      <OutputBar state={state} title="Moving Base" make={() => { const from = endpointOf(prefix, 9600); return from && { id: 'movingbase', from, rate: hz(rate), rally, height } }} />
    </div>
  )
}
