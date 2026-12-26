import { useCallback, useEffect, useState } from 'react'
import type { SigningState, VehicleSigning } from '@tgcs/core/api/signing.ts'
import { Button, Card, confirm, Field, IconButton, showError, toast } from '../../components/index.ts'
import { desktop, link, useSelectedKey, useSelectedVehicle, vehicleName } from '../../stores/index.ts'
import { Bar, Row } from './parts.tsx'
import { strengthText } from './strength.ts'

const title = 'MAVLink Signing'
/** The keys, and which the vehicle uses. TP Controls/AuthKeys.cs. Opening it sends nothing. */
export default function Signing() {
  const vehicle = useSelectedVehicle(), key = useSelectedKey()
  const [state, setState] = useState<SigningState>({ keys: [] })
  const [now, setNow] = useState<VehicleSigning>()
  const [name, setName] = useState(''), [phrase, setPhrase] = useState(''), [busy, setBusy] = useState('')
  useEffect(() => { void desktop.call('app.info', {}).then((i) => link.call('signing.load', { dataDir: i.dataDir })).then(setState).catch((e: unknown) => showError(title, e)) }, [])
  const ask = useCallback(() => { if (key) void link.call('signing.vehicle', { vehicle: key }).then(setNow, () => setNow(undefined)) }, [key])
  useEffect(() => {
    setNow(undefined)
    ask()
    const timer = setInterval(ask, 1000)
    return () => { clearInterval(timer) }
  }, [ask])

  const run = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what)
    try { await work() } catch (e) { void showError(title, e) } finally { setBusy('') }
  }
  const add = () => run('add', async () => {
    if (!name.trim() || !phrase) throw new Error('Give the key a name and a passphrase')
    if (state.keys.some((k) => k.name === name.trim())) throw new Error('There is a key of this name already')
    setState(await link.call('signing.add', { name, passphrase: phrase }))
    setName('')
    setPhrase('')
  })
  const use = (k: string | null) => vehicle && run(k ?? '', async () => {
    const who = vehicleName(vehicle)
    if (!(await confirm(k === null
      ? { title, text: `Have ${who} stop signing? Anyone who reaches its radio can control it then.`, action: 'Disable signing', danger: true }
      : { title, text: `Set ${who} up to use the key ${k}? From then on it takes commands only from programs that have this key, except over USB.`, action: 'Use' }))) return
    await link.call('signing.use', { vehicle: vehicle.key, name: k })
    toast({ title: k === null ? `${who} no longer signs` : `${who} uses the key ${k}` })
    ask()
  })
  const remove = (k: string) => run(`delete ${k}`, async () => {
    if (await confirm({ title, text: `Delete the key ${k}? A vehicle that has it can then only be reached over USB, or with the same passphrase again.`, action: 'Delete', danger: true })) setState(await link.call('signing.remove', { name: k }))
  })
  const importKeys = () => run('import', async () => {
    const file = await desktop.call('file.choosePath', { title: 'Titan Planner’s keys', directory: false, filters: [{ name: 'authkeys.xml', extensions: ['xml', 'v1'] }] })
    if (!file) return
    const { added, ...rest } = await link.call('signing.import', { path: file })
    setState(rest)
    toast({ title: added === 1 ? '1 key imported' : `${added} keys imported` })
  })
  const setAside = () => run('aside', async () => {
    if (!(await confirm({ title, text: 'Start again without keys? The file that can’t be read is kept under another name.', action: 'Start again', danger: true }))) return
    const { movedTo, ...rest } = await link.call('signing.setAside', {})
    setState(rest)
    toast({ title: `The old file is now ${movedTo}` })
  })
  const inUse = !now?.signing ? 'None' : now.key ?? 'One that isn’t here'
  const hint = strengthText(phrase)
  return (
    <div className="col g8">
      <Card title="This vehicle">
        <Row name="Key in use"><span className="s14">{vehicle ? inUse : '–'}</span><Button disabled={!vehicle || !now?.signing || busy !== ''} onClick={() => void use(null)}>Disable signing</Button></Row>
        <Row name="Signed messages received"><span className="n s14">{vehicle ? now?.received ?? 0 : '–'}</span></Row>
      </Card>
      <Card title="New key">
        <Row name="Name"><Field onCard aria-label="Name" width={260} value={name} onChange={setName} /></Row>
        <Row name="Passphrase" hint={<span className={hint.tone}>{hint.text}</span>}><Field onCard type="password" aria-label="Passphrase" width={260} value={phrase} onChange={setPhrase} onKeyDown={(e) => { if (e.key === 'Enter') void add() }} /></Row>
        <div className="fx g8"><span className="grow" /><Button busy={busy === 'import'} disabled={!!state.problem} onClick={() => void importKeys()}>Import from Titan Planner</Button><Button variant="primary" busy={busy === 'add'} disabled={!!state.problem} onClick={() => void add()}>Add</Button></div>
      </Card>
      <Card title="Keys">
        {state.problem ? <div className="fx g8"><p className="grow s12 rd" role="alert">{state.problem}</p><Button onClick={() => void setAside()}>Start again</Button></div>
          : state.keys.length === 0 ? <p className="s12 t3">No keys yet</p> : (
            <div className="oscroll"><table className="otab s12"><thead><tr><th>Name</th><th>Use</th><th>Key</th><th><span className="sr">Delete</span></th></tr></thead>
              <tbody>{state.keys.map((k) => (
                <tr key={k.name}><td>{k.name}</td>
                  <td><Button size="small" aria-label={`Use ${k.name}`} busy={busy === k.name} disabled={!vehicle || busy !== ''} onClick={() => void use(k.name)}>Use</Button></td>
                  <td className="sel-text">{k.key}</td><td><IconButton icon="trash" label={`Delete ${k.name}`} onClick={() => void remove(k.name)} /></td></tr>
              ))}</tbody></table></div>
          )}
      </Card>
      <Bar status={vehicle ? (now?.signing ? 'The vehicle signs' : 'The vehicle doesn’t sign') : 'Not connected'} tone={!vehicle ? 'off' : now?.signing ? (now.key === null ? 'caution' : 'good') : 'off'} />
    </div>
  )
}
