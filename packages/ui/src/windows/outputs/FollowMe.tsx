import { Card, NumberField } from '../../components/index.ts'
import { link, useSelectedVehicle, useSetting, useSettingsFrom, useUnits } from '../../stores/index.ts'
import { GpsText } from './GpsText.tsx'
import { EndpointRows, endpointOf, hz, OutputBar, RateRow, Row, useOutput } from './parts.tsx'
import { useState } from 'react'

const prefix = 'FollowMe'
/** TP Controls/FollowMe.cs */
export default function FollowMe() {
  const state = useOutput('followme'), vehicle = useSelectedVehicle(), unit = useUnits().alt
  useSettingsFrom(prefix)
  const [rate, setRate] = useSetting(`${prefix}_rate`, '1hz')
  const [typed, setHeight] = useState<number>()
  // meters above home; TP starts with 10 for a copter and 100 for the rest
  const height = typed ?? (vehicle?.firmware === 'ArduCopter2' ? 10 : 100)
  const set = (o: { rate?: number; height?: number }) => { if (state.running) void link.call('output.set', { id: 'followme', ...o }) }
  return (
    <div className="col g8">
      <Card title="GPS of this computer">
        <EndpointRows prefix={prefix} name="GPS on" baud={9600} disabled={state.running} />
        <Row name="GPS position"><GpsText gps={state.gps} /></Row>
      </Card>
      <Card title="How it follows">
        <Row name="Height"><NumberField onCard aria-label="Height" width={230} unit={unit.name} value={Number((height * unit.multiplier).toFixed(1))} min={1} max={10000} decimals={1} onChange={(v) => {
          const meters = v / unit.multiplier
          setHeight(meters)
          set({ height: meters })
        }} /></Row>
        <RateRow value={rate} onChange={(r) => { setRate(r); set({ rate: hz(r) }) }} />
        <p className="s12 yl">The vehicle follows in Guided only. It goes to the GPS at this height above home, whatever is in its way.</p>
      </Card>
      <OutputBar state={state} title="Follow Me" make={() => { const from = vehicle && endpointOf(prefix, 9600); return from && { id: 'followme', from, rate: hz(rate), height } }} />
    </div>
  )
}
