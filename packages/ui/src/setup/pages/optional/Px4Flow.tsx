/** TP ConfigHWPX4Flow.cs and its Layout. */
import { useEffect, useRef, useState } from 'react'
import type { FlowPicture } from '@tgcs/core/api/px4flow.ts'
import { Button, Card, showError } from '../../../components/index.ts'
import { link, useSelectedKey } from '../../../stores/index.ts'
import { Said, SetupPage } from '../mandatory/parts.tsx'

export default function Px4Flow() {
  const key = useSelectedKey()
  const [state, setState] = useState<'off' | 'asked' | 'on'>('off'), [seen, setSeen] = useState(false)
  const run = useRef<AbortController>(undefined), canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => () => run.current?.abort(), [])
  const draw = ({ width, height, pixels }: FlowPicture) => {
    const c = canvas.current, to = c?.getContext('2d')
    if (!c || !to) return
    Object.assign(c, { width, height })
    const image = to.createImageData(width, height)
    pixels.forEach((p, i) => image.data.set([p, p, p, 255], i * 4))
    to.putImageData(image, 0, 0)
    setSeen(true)
  }
  const focus = async () => {
    if (!key) return
    const mine = new AbortController()
    run.current = mine
    setState('asked')
    setSeen(false)
    try {
      await link.call('px4flow.focus', { vehicle: key }, { signal: mine.signal, onProgress: (p) => (p === 'on' ? setState('on') : draw(p)) })
    } catch (e) {
      await showError('PX4Flow', e)
    }
    setState('off')
  }
  return (
    <SetupPage title="PX4Flow">
      <div className="opt-page col g12"><div className="cards">
        <Card title="Focus the lens">
          <p className="about">Point the sensor at something with fine detail, as far away as the ground will mostly be. In focus mode it sends only its picture, sharper than it needs: loosen the lens's ring and turn the lens until the picture is sharp, then tighten the ring.</p>
          <div className="fx g10 wrap">
            {state === 'off' ? <Button variant="primary" disabled={!key} onClick={() => void focus()}>Focus Mode</Button> : <Button onClick={() => run.current?.abort()}>Leave Focus Mode</Button>}
            {!key ? <Said tone="caution">Connect to the sensor first.</Said> : state !== 'off' && !seen && <Said>Its picture shows here as it comes.</Said>}
          </div>
        </Card>
        {state !== 'off' && <Card title="What it sees"><canvas ref={canvas} className="flow" role="img" aria-label="What the sensor sees" /></Card>}
      </div></div>
    </SetupPage>
  )
}
