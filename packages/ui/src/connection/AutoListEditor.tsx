import './AutoListEditor.css'
import { parseAutoList, type AutoEntry } from '@tgcs/core/link/auto-list.ts'
import { Button, IconButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Field } from '../components/Field.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Select } from '../components/Select.tsx'
import { useSetting } from '../stores/settings.ts'

const kinds = { 'Udp Inbound': 'UDP, listen', 'Udp Outbound': 'UDP, to a host', 'Tcp Outbound': 'TCP, to a host', 'Tcp Inbound': 'TCP, listen', 'Serial Outbound': 'Serial, any port' }
type Kind = keyof typeof kinds

/** What announces itself over zeroconf is found and asked about, never connected to by itself. MainV2.cs StartUDPMavlink */
export function NetworkDiscovery() {
  const [discover, setDiscover] = useSetting('auto_discover', true)
  return (
    <section className="col g8" aria-label="Network discovery">
      <h3 className="cap">Network discovery</h3>
      <Checkbox checked={discover} onChange={setDiscover}>Find vehicles and cameras on this network, and ask before connecting</Checkbox>
    </section>
  )
}

/** TP's `AutoConnect` list, which TP leaves to its config.xml: what is listened for, or tried, as the app starts. */
export function AutoListEditor() {
  const [json, setJson] = useSetting('AutoConnect', '')
  const list = parseAutoList(json)
  const save = (next: AutoEntry[]) => setJson(JSON.stringify(next))
  const change = (at: number, c: Partial<AutoEntry>) => save(list.map((e, i) => (i === at ? { ...e, ...c } : e)))
  // each keeps its place in the list, which TP reads too
  const all = list.map((e, i) => [e, i] as const)
  const links = all.filter(([e]) => e.Format !== 'Video'), videos = all.filter(([e]) => e.Format === 'Video')
  return (
    <section className="col g8 auto-list" aria-label="Connect automatically">
      <div className="fx g8"><h3 className="cap grow">Connect automatically, while nothing is connected</h3>
        <Button size="small" disabled={json === ''} onClick={() => setJson(null)}>Defaults</Button>
        <Button size="small" icon="plus" onClick={() => save([...list, { Label: 'New', Enabled: false, Port: 14552, Protocol: 'Udp', Format: 'MAVLink', Direction: 'Inbound', ConfigString: '' }])}>Add</Button>
      </div>
      {links.length > 0 && (
        <Card className="entries">
          <div className="row cap" aria-hidden><span /><span>Name</span><span>Type</span><span>Host</span><span>Port or baud</span><span /></div>
          {links.map(([e, i]) => (
            <div className="row" key={i}>
              <Checkbox checked={e.Enabled} label={`Use ${e.Label}`} onChange={(on) => change(i, { Enabled: on })} />
              <Field onCard small aria-label="Name" value={e.Label} onChange={(v) => change(i, { Label: v })} />
              <Select onCard small label={`Kind of ${e.Label}`} value={`${e.Protocol} ${e.Direction}` as Kind} options={Object.entries(kinds).map(([value, label]) => ({ value: value as Kind, label }))}
                onChange={(k) => change(i, { Protocol: k.split(' ')[0] as AutoEntry['Protocol'], Direction: k.split(' ')[1] as AutoEntry['Direction'] })} />
              {e.Direction === 'Outbound' && e.Protocol !== 'Serial' ? <Field onCard small className="num" aria-label={`Host of ${e.Label}`} value={e.ConfigString} onChange={(v) => change(i, { ConfigString: v })} /> : <span />}
              <NumberField onCard small aria-label={e.Protocol === 'Serial' ? `Baud rate of ${e.Label}` : `Port of ${e.Label}`} min={1} max={e.Protocol === 'Serial' ? 4_000_000 : 65535} value={e.Port} onChange={(v) => change(i, { Port: v })} />
              <IconButton icon="x" iconSize={14} label={`Remove ${e.Label}`} onClick={() => save(list.filter((_, j) => j !== i))} />
            </div>
          ))}
        </Card>
      )}
      {videos.length > 0 && <>
        <h3 className="cap">Video</h3>
        <Card className="entries">
          {videos.map(([e, i]) => (
            <div className="row video" key={i}><Checkbox checked={e.Enabled} onChange={(on) => change(i, { Enabled: on })}>{e.Label}</Checkbox><span className="s12 t2">Port <span className="n">{e.Port}</span></span></div>
          ))}
        </Card>
      </>}
    </section>
  )
}
