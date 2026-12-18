import { Card } from '../../components/index.ts'
import { link, useSetting, useSettingsFrom } from '../../stores/index.ts'
import { EndpointRows, endpointOf, hz, Last, OutputBar, RateRow, useOutput } from './parts.tsx'

const prefix = 'SerialOutputNMEA'
/** TP Controls/SerialOutputNMEA.cs */
export default function Nmea() {
  const state = useOutput('nmea')
  // the button knows of a port that is picked
  useSettingsFrom(prefix)
  const [rate, setRate] = useSetting(`${prefix}_rate`, '5hz')
  const change = (r: string) => {
    setRate(r)
    if (state.running) void link.call('output.set', { id: 'nmea', rate: hz(r) })
  }
  return (
    <div className="col g8">
      <Card title="Connection"><EndpointRows prefix={prefix} name="Send to" baud={57600} disabled={state.running} /><RateRow value={rate} onChange={change} /></Card>
      {state.running && <Card title="Last sent"><Last text={state.last} /></Card>}
      <OutputBar state={state} title="NMEA" make={() => { const to = endpointOf(prefix, 57600); return to && { id: 'nmea', to, rate: hz(rate) } }} />
    </div>
  )
}
