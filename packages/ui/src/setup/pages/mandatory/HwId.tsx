/** TP ConfigHWIDs.cs: the sensors the vehicle has found, by the IDs it keeps of them. */
import { addressOf, busOf, sensorOf, typeOf } from '@tgcs/core/setup/device-id.ts'
import { Button, toast } from '../../../components/index.ts'
import { useMeta } from '../../../params/index.ts'
import { useParams } from '../../../stores/index.ts'
import { About, SetupPage, Table, Tr } from './parts.tsx'

export default function HwId() {
  const params = useParams(), meta = useMeta()
  const rows = [...params.values()].flatMap(({ name, value }) => {
    const s = value > 0 ? sensorOf(name) : undefined
    return s ? [{ param: name, sensor: s.name, place: s.place, id: value, device: typeOf(name, value), bus: busOf(value), address: addressOf(value) }] : []
  }).sort((a, b) => a.place - b.place || (a.param < b.param ? -1 : 1))
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => toast({ key: 'copied', tone: 'success', title: what, duration: 1500 }), () => undefined)
  // as a spreadsheet takes it
  const all = () => ['Parameter\tSensor\tDevice\tBus\tAddress\tID', ...rows.map((r) => [r.param, r.sensor, r.device, r.bus, r.address, r.id].join('\t'))].join('\n')
  return (
    <SetupPage title="HW ID" actions={<Button icon="file" style={{ marginLeft: 'auto' }} disabled={rows.length === 0} onClick={() => copy(all(), 'Copied')}>Copy All</Button>}>
      {rows.length === 0 ? <About>The vehicle has found no sensors.</About> : <Table label="Sensors" columns="2fr 2fr 1.2fr 1fr 110px" least={600} heads={['Sensor', 'Device', 'Bus', 'Address', 'ID']}>
        {rows.map((r) => <Tr key={r.param} cells={[<span className="n" key="s" data-tip={meta(r.param)?.description ?? r.param}>{r.sensor}</span>, r.device, r.bus, r.address,
          <button type="button" key="i" className="lk t2" aria-label={`Copy the ID of ${r.sensor}`} onClick={() => copy(`${r.id}`, 'ID copied')}>{r.id}</button>]} />)}
      </Table>}
    </SetupPage>
  )
}
