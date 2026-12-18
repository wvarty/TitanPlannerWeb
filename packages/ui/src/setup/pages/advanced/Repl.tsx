/** SETUP, Script REPL: a prompt of the vehicle's Lua scripting. TP ConfigREPL.cs. */
import { useEffect, useRef, useState } from 'react'
import { Button, showError } from '../../../components/index.ts'
import { link, useSelectedKey } from '../../../stores/index.ts'
import { SetupPage } from '../mandatory/parts.tsx'
import { addText, Screen } from './Screen.tsx'

export default function Repl() {
  const vehicle = useSelectedKey()
  const [text, setText] = useState(''), [on, setOn] = useState(false)
  const stop = useRef<AbortController>(undefined)
  useEffect(() => () => stop.current?.abort(), [])
  const say = (t: string) => setText((s) => addText(s, t))
  const start = () => {
    const own = stop.current = new AbortController()
    setText('Starting REPL\n')
    setOn(true)
    link.call('repl.open', { vehicle: vehicle! }, { signal: own.signal, onProgress: say })
      .then((r) => { if (r.outcome !== 'accepted') say(`The vehicle didn't start it: ${r.text}. It needs scripting (SCR_ENABLE), and firmware that still has the REPL: ArduPilot has taken it out of its newer versions.\n`) })
      .catch((e: unknown) => { if (!own.signal.aborted) void showError('Script REPL', e) })
      .finally(() => setOn(false))
  }
  return (
    <SetupPage title="Script REPL">
      <div className="fx g8"><Button variant="primary" disabled={on || !vehicle} onClick={start}>Start</Button><Button disabled={!on} onClick={() => stop.current?.abort()}>Stop</Button></div>
      <Screen text={text} on={on} label="Script REPL" onLine={(l) => {
        say(`${l}\n`)
        link.call('repl.write', { text: `${l}\n` }).catch((e: unknown) => showError('Script REPL', e))
      }} />
    </SetupPage>
  )
}
