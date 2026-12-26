import './plugins.css'
import { useEffect, useState } from 'react'
import { permissions } from '@tgcs/plugins'
import { Button, Checkbox, Dialog, showError } from '../components/index.ts'
import { confirm } from '../components/dialogs.tsx'
import { desktop } from '../stores/index.ts'
import { findPlugins, isBundled, isOn, turn, usePlugins, type PluginStatus } from './store.ts'

const states: Record<PluginStatus['state'], string> = { off: 'Off', starting: 'Starting', running: 'Running', declined: 'Not needed', failed: 'Failed', 'not answering': 'Stopped: hung' }
const mayDo = (p: PluginStatus): string[] => [...p.manifest.permissions.map((x) => permissions[x]), ...(p.manifest.settings.length ? [`Change the settings ${p.manifest.settings.join(', ')}`] : [])]

/** Ctrl+P. TP Plugin/PluginUI.cs, whose changes wait for a restart; here they work at once. */
export default function Manager() {
  const { path, plugins, broken } = usePlugins()
  const [open, setOpen] = useState(false)
  const refresh = () => findPlugins().catch((e: unknown) => showError('Plugins', e))
  useEffect(() => { void refresh() }, [])
  const change = async (p: PluginStatus, on: boolean) => {
    const asks = mayDo(p)
    if (on && !isBundled(p) && !await confirm({ title: 'Plugins', text: `Run ${p.manifest.name}${p.manifest.author && ` by ${p.manifest.author}`}? ${asks.length ? `It may:\n\n${asks.map((a) => `•  ${a}`).join('\n')}` : 'It asks for nothing beyond the interface.'}`, action: 'Run' })) return
    turn(p, on)
  }
  const failed = plugins.filter((p) => p.errors.length)
  return (
    <div className="plugins col g8">
      <div className="row s12 t3"><span className="name">Name</span><span className="at">Version</span><span className="at">State</span><span className="at">Enabled</span></div>
      <div className="list" role="list" aria-label="Plugins">
        {plugins.map((p) => (
          <div className="row" role="listitem" key={p.id} aria-label={p.manifest.name}>
            <span className="name col">
              <span className="fw6 el">{p.manifest.name}<span className="t3 s12">{p.manifest.author && `  ${p.manifest.author}`}{!isBundled(p) && `  ${p.id}`}</span></span>
              <span className="s11 t2 el" data-tip={mayDo(p).join('\n') || undefined}>{mayDo(p).join(' · ') || 'Only the interface'}</span>
            </span>
            <span className="at n s12">{p.manifest.version}</span>
            <span className={`at s12 ${p.state === 'running' ? 'gn' : p.state === 'failed' || p.state === 'not answering' ? 'rd' : 't2'}`}>{states[p.state]}</span>
            <span className="at"><Checkbox label={`Enable ${p.manifest.name}`} checked={isOn(p)} onChange={(on) => void change(p, on)} /></span>
          </div>
        ))}
        {plugins.length === 0 && <p className="t3">There are no plugins</p>}
      </div>
      <div className="fx g8">
        <Button size="small" disabled={!path} onClick={() => void desktop.call('shell.showItem', { path }).catch((e: unknown) => showError('Plugins', e))}>Open Folder</Button>
        <Button size="small" onClick={() => void refresh()}>Refresh</Button>
        {failed.length + broken.length > 0 && <Button size="small" variant="danger-text" onClick={() => setOpen(true)}>Errors</Button>}
        <span className="grow" />
        {broken.length > 0 && <span className="s12 yl">{broken.length === 1 ? 'One plugin couldn’t be read' : `${broken.length} plugins couldn’t be read`}</span>}
      </div>
      {open && (
        <Dialog title="Errors" width={620} onClose={() => setOpen(false)} footer={<Button variant="primary" onClick={() => setOpen(false)}>OK</Button>}>
          <pre className="errs id">{[...broken.map((b) => `${b.folder}\n${b.error}`), ...failed.map((p) => `${p.manifest.name}\n${p.errors.join('\n')}`)].join('\n\n')}</pre>
        </Dialog>
      )}
    </div>
  )
}
