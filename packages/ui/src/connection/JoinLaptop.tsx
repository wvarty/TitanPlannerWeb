import './share.css'
import { useEffect, useRef, useState } from 'react'
import { readJoinLink, type JoinCode, type Role } from '@tpn/core/share/session.ts'
import { Button, Card, Dialog, Field, Icon, Segmented, Tag } from '../components/index.ts'
import { showError } from '../components/dialogs.tsx'
import { askControl, deviceName, giveControl, joinKnown, joinLaptop, leaveLaptop, setDeviceName, useLaptop, wordsOf } from './laptop.ts'

/** In Connection on a phone or tablet: the laptop it is joined to, or a way to join one. */
export function LaptopCard() {
  const l = useLaptop()
  const [scan, setScan] = useState(false)
  const joined = l.status === 'joined' || l.status === 'lost'
  return (
    <>
      <div className="sec"><h3 className="cap">Laptop</h3></div>
      {joined ? (
        <Card className="lcard">
          <div className="fx g8"><Icon name="monitor" /><span className="bb el grow">{l.name}</span>{l.status === 'lost' ? <Tag tone="bad">Not reached</Tag> : l.role === 'control' ? <Tag tone="accent">You have control</Tag> : <Tag>View only</Tag>}</div>
          <div className="fx g8"><ControlButton /><Button onClick={leaveLaptop}>Leave</Button></div>
        </Card>
      ) : (
        <Card className="lcard">
          <span className="t2">See and fly the aircraft over the laptop’s link, on the same Wi-Fi.</span>
          <div className="fx g8">
            <Button busy={l.status === 'joining'} onClick={() => setScan(true)}>Scan the Laptop’s Code</Button>
            {l.known !== undefined && <Button disabled={l.status === 'joining'} onClick={() => void joinKnown().catch((e: unknown) => showError(`Could not join ${l.known}`, e))}>Join {l.known}</Button>}
          </div>
        </Card>
      )}
      {scan && <Join onClose={() => setScan(false)} />}
    </>
  )
}
export function ControlButton() {
  const { status, role, asked } = useLaptop()
  if (status !== 'joined') return null
  return role === 'control' ? <Button onClick={giveControl}>Give Back Control</Button> : <Button variant="primary" disabled={asked} onClick={askControl}>{asked ? 'Asked for Control' : 'Ask for Control'}</Button>
}
/** In the place of the commands, while somebody else has them. */
export function WhoHasControl() {
  const { name, controller } = useLaptop()
  return <div className="trow twho" data-part="command-row"><Icon name="monitor" size={22} /><span className="col grow"><span className="bb el">{controller ?? name}</span><span className="t2">has control</span></span><ControlButton /></div>
}

/** The page was opened by a laptop's code. */
export function JoinOffer() {
  const offer = useLaptop((s) => s.offer)
  return offer ? <Join key={wordsOf(offer)} offer={offer} onClose={() => useLaptop.setState({ offer: undefined })} /> : null
}

/** The code, by the camera or as text; then the words that both screens show, and what this device may do. */
export function Join({ offer, onClose }: { offer?: JoinCode; onClose(): void }) {
  const [code, setCode] = useState(offer), [text, setText] = useState(''), [want, setWant] = useState<Role>('view'), [busy, setBusy] = useState(false), [name, setName] = useState(deviceName)
  const read = (t: string) => {
    setText(t)
    const c = readJoinLink(t)
    if (c) setCode(c)
  }
  const join = () => {
    if (!code) return
    setBusy(true)
    setDeviceName(name)
    joinLaptop(code, want).then(onClose, (e: unknown) => {
      setBusy(false)
      setCode(undefined)
      setText('')
      showError(`Could not join ${code.name}`, e)
    })
  }
  if (!code) return (
    <Dialog title="Scan the Laptop’s Code" width={460} onClose={onClose}>
      <span className="t2">On the laptop: Connection, Phones and Tablets.</span>
      <Camera onRead={read} />
      <label className="col g4"><span className="t2">Or paste the code’s address</span><Field value={text} onChange={read} placeholder="http://…/#join?…" /></label>
      {text !== '' && <span className="rd" role="alert">That is not a code of Titan Planner Web.</span>}
    </Dialog>
  )
  return (
    <Dialog title={`Join ${code.name}`} width={460} onClose={onClose} footer={<><Button size="large" onClick={onClose}>Cancel</Button><Button size="large" variant="primary" busy={busy} onClick={join}>Join</Button></>}>
      <span className="t2">Check that the laptop shows the same words:</span>
      <span className="share-words">{wordsOf(code)}</span>
      <Segmented label="What this device does" look="accent" value={want} onChange={setWant} options={[{ value: 'view', label: 'View' }, { value: 'control', label: 'Control' }]} />
      <span className="t2">{want === 'view' ? 'The map, HUD and messages. Nothing can be sent to the aircraft.' : 'Also fly it. The laptop has to agree.'}</span>
      <label className="col g4"><span className="t2">This device’s name on the laptop</span><Field value={name} onChange={setName} /></label>
    </Dialog>
  )
}

/** Android's WebView has no detector of its own: the picture is read here. */
function Camera({ onRead }: { onRead(text: string): void }) {
  const video = useRef<HTMLVideoElement>(null), got = useRef(onRead)
  const [error, setError] = useState<string>()
  useEffect(() => { got.current = onRead })
  useEffect(() => {
    let stream: MediaStream | undefined, stopped = false, timer: number | undefined
    const begin = async () => {
      const media = navigator.mediaDevices as MediaDevices | undefined
      if (!media) throw new Error('The camera needs the app, or a page over https.')
      const [{ decodeQR }, opened] = await Promise.all([import('qr/decode.js'), media.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } })])
      stream = opened
      const box = video.current
      if (stopped || !box) return stream.getTracks().forEach((t) => t.stop())
      box.srcObject = stream
      await box.play()
      const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })
      const look = () => {
        if (stopped || !g) return
        const scale = Math.min(1, 800 / Math.max(box.videoWidth, box.videoHeight, 1))
        canvas.width = Math.round(box.videoWidth * scale)
        canvas.height = Math.round(box.videoHeight * scale)
        if (canvas.width > 0) {
          g.drawImage(box, 0, 0, canvas.width, canvas.height)
          try {
            const text = decodeQR(g.getImageData(0, 0, canvas.width, canvas.height))
            if (readJoinLink(text)) return got.current(text)
          } catch { /* none in this picture */ }
        }
        timer = window.setTimeout(look, 150)
      }
      look()
    }
    begin().catch((e: unknown) => stopped || setError(e instanceof DOMException && e.name === 'NotAllowedError' ? 'The camera is not allowed for this app.' : e instanceof Error ? e.message : String(e)))
    return () => {
      stopped = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  return error ? <span className="yl" role="status">{error}</span> : <video ref={video} className="share-camera" muted playsInline aria-label="Camera" />
}
