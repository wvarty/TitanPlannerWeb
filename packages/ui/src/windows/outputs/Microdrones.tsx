import { Card } from '../../components/index.ts'
import { useSettingsFrom } from '../../stores/index.ts'
import { EndpointRows, endpointOf, Last, OutputBar, useOutput } from './parts.tsx'

const prefix = 'SerialOutputMD'
/** TP Controls/SerialOutputMD.cs */
export default function Microdrones() {
  const state = useOutput('microdrones')
  // the button knows of a port that is picked
  useSettingsFrom(prefix)
  return (
    <div className="col g8">
      <Card title="Connection"><EndpointRows prefix={prefix} name="Send to" baud={57600} disabled={state.running} /></Card>
      {state.running && <Card title="Last sent"><Last text={state.last} /></Card>}
      <OutputBar state={state} title="microdrones" make={() => { const to = endpointOf(prefix, 57600); return to && { id: 'microdrones', to } }} />
    </div>
  )
}
