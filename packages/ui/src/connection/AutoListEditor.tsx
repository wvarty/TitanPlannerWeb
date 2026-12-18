import { parseAutoList, type AutoEntry } from '@tpn/core/link/auto-list.ts'
import { Button, IconButton } from '../components/Button.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Field } from '../components/Field.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Select } from '../components/Select.tsx'
import { useSetting } from '../stores/settings.ts'

const kinds = { 'Udp Inbound': 'UDP, listen', 'Udp Outbound': 'UDP, to a host', 'Tcp Outbound': 'TCP, to a host', 'Tcp Inbound': 'TCP, listen', 'Serial Outbound': 'Serial, any port' }
type Kind = keyof typeof kinds

/** TP's `AutoConnect` list, which TP leaves to its config.xml: what is listened for, or tried, as the app starts. */
export function AutoListEditor() {
  const [json, setJson] = useSetting('AutoConnect', '')
  const [discover, setDiscover] = useSetting('auto_discover', true)
  const list = parseAutoList(json)
  const save = (next: AutoEntry[]) => setJson(JSON.stringify(next))
  const change = (at: number, c: Partial<AutoEntry>) => save(list.map((e, i) => (i === at ? { ...e, ...c } : e)))
  return (
    <section className="col auto-list" aria-label="Connects by itself">
      <div className="fx g8"><h3 className="cap grow">Connects by itself</h3>
        <Button size="small" onClick={() => save([...list, { Label: 'New', Enabled: false, Port: 14552, Protocol: 'Udp', Format: 'MAVLink', Direction: 'Inbound', ConfigString: '' }])}>Add</Button>
        <Button size="small" disabled={json === ''} onClick={() => setJson(null)}>Defaults</Button>
      </div>
      <div className="col list" style={{ maxHeight: 260, overflow: 'auto' }}>
        {list.map((e, i) => e.Format === 'Video' ? (
          <div className="fx g8 net" key={i}><Checkbox checked={e.Enabled} onChange={(on) => change(i, { Enabled: on })}>{e.Label}</Checkbox><span className="grow" /><span className="s12 t2">Video, {e.Port}</span></div>
        ) : (
          <div className="fx g8 net" key={i}>
            <Checkbox checked={e.Enabled} label={`Use ${e.Label}`} onChange={(on) => change(i, { Enabled: on })} />
            <Field small width={150} aria-label="Name" value={e.Label} onChange={(v) => change(i, { Label: v })} />
            <Select small width={130} label={`Kind of ${e.Label}`} value={`${e.Protocol} ${e.Direction}` as Kind} options={Object.entries(kinds).map(([value, label]) => ({ value: value as Kind, label }))}
              onChange={(k) => change(i, { Protocol: k.split(' ')[0] as AutoEntry['Protocol'], Direction: k.split(' ')[1] as AutoEntry['Direction'] })} />
            {e.Direction === 'Outbound' && e.Protocol !== 'Serial' && <Field small width={90} className="num" aria-label={`Host of ${e.Label}`} value={e.ConfigString} onChange={(v) => change(i, { ConfigString: v })} />}
            <NumberField small width={80} aria-label={e.Protocol === 'Serial' ? `Baud rate of ${e.Label}` : `Port of ${e.Label}`} min={1} max={e.Protocol === 'Serial' ? 4_000_000 : 65535} value={e.Port} onChange={(v) => change(i, { Port: v })} />
            <span className="grow" /><IconButton icon="x" label={`Remove ${e.Label}`} onClick={() => save(list.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>
      <Checkbox checked={discover} onChange={setDiscover}>Look for vehicles that announce themselves on this network</Checkbox>
    </section>
  )
}
