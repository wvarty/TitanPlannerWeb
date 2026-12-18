import './scripts.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Checkbox, Dot, Field, useContextMenu } from '../../components/index.ts'
import { showError } from '../../components/dialogs.tsx'
import { desktop, link, useSelectedKey, useSetting } from '../../stores/index.ts'
import { Editor } from './Editor.tsx'
import { elapsed, followScripts, statusOf, useScripts } from './store.ts'

/** Python scripts. TP FlightData.cs tabScripts, Script.cs and ScriptConsole.cs. */
export default function Scripts() {
  const { path, run, output } = useScripts()
  const vehicle = useSelectedKey()
  const [redirect, setRedirect] = useState(true)
  const [edited, setEdited] = useState<string>()
  const [now, setNow] = useState(() => Date.now())
  const [distunits] = useSetting('distunits', 'Meters')
  const [altunits] = useSetting('altunits', 'Meters')
  const [speedunits] = useSetting('speedunits', 'meters_per_second')
  const running = run?.outcome === 'running'
  useEffect(followScripts, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [running])

  // the end stays in view until someone scrolls up: TP's Autoscroll
  const box = useRef<HTMLPreElement>(null)
  const atEnd = useRef(true)
  const shown = redirect ? output : run?.error ?? ''
  useLayoutEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight
  }, [shown])
  const { onContextMenu, menu } = useContextMenu(() => [
    { label: 'Copy All', disabled: shown === '', onSelect: () => void desktop.call('clipboard.write', { text: shown }).catch(console.error) },
    { label: 'Clear', disabled: shown === '', onSelect: () => useScripts.setState({ output: '' }) },
  ], 'Output')

  const select = async () => {
    try {
      const file = await desktop.call('file.choosePath', { title: 'Select Script', filters: [{ name: 'Python Script', extensions: ['py'] }], directory: false })
      if (file !== null) useScripts.setState({ path: file })
    } catch (e) {
      void showError('Select Script', e)
    }
  }
  const start = async () => {
    if (!path) return
    atEnd.current = true
    try {
      await link.call('scripts.run', { path, vehicle, units: { distunits, altunits, speedunits } })
      setNow(Date.now())
    } catch (e) {
      void showError('Bad Script', e)
    }
  }
  const status = statusOf(run)
  return (
    <div className="col scripts">
      <div className="fx g6">
        <Field className="grow id s12" aria-label="Selected Script" onCard readOnly value={path ?? ''} placeholder="None" title={path} />
        <Button size="small" disabled={running} onClick={() => void select()}>Select Script</Button>
      </div>
      <div className="fx g6 wrap">
        <Button size="small" variant="primary" disabled={!path || running} onClick={() => void start()}>Run Script</Button>
        <Button size="small" variant="danger" disabled={!running} onClick={() => void link.call('scripts.abort', {}).catch((e: unknown) => showError('Abort Script', e))}>Abort Script</Button>
        <Button size="small" disabled={!path || running} tip="Edit Selected Script" onClick={() => void link.call('scripts.read', { path: path! }).then(setEdited, (e: unknown) => showError('Edit Script', e))}>Edit</Button>
        <span className="grow" />
        <Checkbox small checked={redirect} onChange={setRedirect} disabled={running}>Redirect output</Checkbox>
      </div>
      <pre className="console id" ref={box} role="log" aria-label="Output" tabIndex={0} onContextMenu={onContextMenu} onScroll={(e) => {
        const el = e.currentTarget
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}>
        {run?.error && shown.trimEnd().endsWith(run.error.trimEnd()) ? <>{shown.slice(0, shown.lastIndexOf(run.error.trimEnd()))}<span className="err">{run.error}</span></> : shown}
        {shown === '' && <span className="note">{!redirect ? 'Output is not redirected here.' : running ? '' : 'What the script prints appears here.'}</span>}
      </pre>
      <div className="fx g6 s12 t2" role="status" aria-label="Script Status">
        <Dot tone={status.tone} />
        {status.text}{run && `, ${elapsed((run.ended ?? Math.max(now, run.started)) - run.started)}`}
      </div>
      {menu}
      {edited !== undefined && path && <Editor path={path} first={edited} onClose={() => setEdited(undefined)} />}
    </div>
  )
}
