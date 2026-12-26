import { useEffect, useState } from 'react'
import type { MirrorState } from '@tgcs/core/api/outputs.ts'
import { Button, Card, Field, Icon } from '../components/index.ts'
import { showError } from '../components/dialogs.tsx'
import { link } from '../stores/clients.ts'
import { useSetting } from '../stores/settings.ts'
import { nativeRadio } from './native-radio.ts'
import { knowRadio, openRadio } from './radios.ts'

/** A copy of what this device's link receives, to a laptop that listens on UDP. The laptop only looks: nothing it sends goes to the aircraft. */
export function SendToLaptop() {
  const [to, setTo] = useSetting('Mobile_SendTo', ''), [busy, setBusy] = useState(false)
  const [state, set] = useState<MirrorState>()
  useEffect(() => {
    link.call('mirror.state', {}).then(set, console.error)
    return link.on('mirror', set)
  }, [])
  const m = /^\s*([\w.-]+)(?::(\d{1,5}))?\s*$/.exec(to), host = m?.[1], port = Number(m?.[2] ?? 14550)
  const start = async () => {
    if (!host) return
    setBusy(true)
    try {
      const id = `send:${host}:${port}`, label = `${host}:${port}`
      knowRadio(nativeRadio(id, label, () => ({ kind: 'udpcl', host, port })))
      await openRadio(id)
      await link.call('mirror.add', { to: { kind: 'native', id, label }, write: false })
    } catch (e) {
      await showError('Could not send to the laptop', e)
    } finally { setBusy(false) }
  }
  return (
    <>
      <div className="sec"><h3 className="cap">Send it to a laptop</h3></div>
      {state?.links.map((l) => <Card row key={l.id}><Icon name="monitor" /><div className="col grow"><span className="bb el">{l.address}</span><span className="s12 t2">{l.status}, UDP</span></div><Button onClick={() => void link.call('mirror.remove', { id: l.id }).catch((e: unknown) => showError('Could not stop it', e))}>Stop</Button></Card>)}
      <div className="fx g8"><div className="grow"><Field value={to} onChange={setTo} aria-label="The laptop’s address" placeholder="192.168.1.20" /></div><Button busy={busy} disabled={!host || port < 1 || port > 65535} onClick={() => void start()}>Send</Button></div>
    </>
  )
}
