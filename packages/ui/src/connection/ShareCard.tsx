import './share.css'
import { useEffect, useMemo, useState } from 'react'
import encodeQR from 'qr'
import type { ShareState } from '@tgcs/core/api/share.ts'
import { Button, Card, Icon, LinkButton, Tag } from '../components/index.ts'
import { showError } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { desktop, link } from '../stores/clients.ts'

const off: ShareState = { on: false, devices: [] }
/** On the laptop: who is joined, who has control, and the code for one more. Off until it is turned on. */
export function ShareCard() {
  const [s, set] = useState(off)
  useEffect(() => {
    const stop = link.on('share', set)
    link.call('share.state', {}).then(set, () => undefined)
    return stop
  }, [])
  const [code, setCode] = useState(false)
  const call = (p: Promise<unknown>) => void p.catch((e: unknown) => showError('Phones and tablets', e))
  return (
    <>
      <div className="sec"><h3 className="cap">Phones and tablets</h3>{s.on && <LinkButton className="s12" onClick={() => { setCode(false); call(link.call('share.stop', {})) }}>Turn Off</LinkButton>}</div>
      {s.on && s.devices.map((d) => (
        <Card key={d.id} className="lcard" aria-label={d.name}>
          <div className="fx g8"><Icon name="phone" /><span className="bb el grow">{d.name}</span>
            {!d.connected ? <span className="s12 t2">Not connected</span> : d.role === 'control' ? <Tag tone="accent">Has control</Tag> : <Tag>View only</Tag>}
            {!d.asks && <Button size="small" aria-label={`Remove ${d.name}`} onClick={() => call(link.call('share.remove', { device: d.id }))}>Remove</Button>}</div>
          {d.asks && <><span className="s12 t2">Wants control. You would still see everything.</span>
            <div className="fx g8"><Button size="small" variant="primary" onClick={() => call(link.call('share.handOver', { device: d.id }))}>Hand Over</Button><Button size="small" onClick={() => call(link.call('share.refuse', { device: d.id }))}>Not Now</Button></div></>}
          {d.role === 'control' && <Button size="small" variant="primary" onClick={() => call(link.call('share.takeBack', {}))}>Take Back Control</Button>}
        </Card>
      ))}
      {!s.on || !code ? <div><Button size="small" onClick={() => { setCode(true); if (!s.on) call(link.call('share.start', { name: '' })) }}>Connect a phone or tablet</Button></div>
        : s.link !== undefined && <Card className="lcard share-code"><Code text={s.link} /><span className="s12 t2">Point the phone’s camera at it, on the same Wi-Fi. It opens in the browser, and works once.</span><span className="share-words">{s.words}</span>
          <LinkButton className="s12" onClick={() => void desktop.call('clipboard.write', { text: s.link! }).then(() => toast({ tone: 'success', title: 'Address copied' }), console.error)}>Copy Address</LinkButton></Card>}
    </>
  )
}
function Code({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const rows = encodeQR(text, 'raw', { ecc: 'medium', border: 3 })
    return { size: rows.length, path: rows.map((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('') }
  }, [text])
  return <svg className="share-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Code to scan"><path d={path} /></svg>
}
/** Asked for from anywhere on the laptop, not only while Connection shows. */
export function followShare(): void {
  const asked = new Set<string>()
  link.on('share', (s) => {
    for (const d of s.devices) {
      if (!d.asks) asked.delete(d.id)
      else if (!asked.has(d.id)) {
        asked.add(d.id)
        toast({ tone: 'caution', title: `${d.name} wants control`, text: 'Hand it over in Connection.' })
      }
    }
  })
}
