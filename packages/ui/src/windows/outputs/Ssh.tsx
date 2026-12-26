import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { KEY_CHANGED } from '@tgcs/core/api/services-ssh-logs.ts'
import { Button, Card, confirm, Field, NumberField, showError } from '../../components/index.ts'
import { readSetting, services, useSetting, writeSetting } from '../../stores/index.ts'
import { Bar } from './parts.tsx'
import { xtermDocument } from './xterm-document.ts'
import { css, token } from '../../theme/tokens.ts'

/** as Download Logs over SSH keeps it */
const keyOf = (host: string, port: number) => `SshHostKey_${host}_${port}`
/** TP Utilities/SSHTerminal.cs, in a window of its own. The password is not kept. */
export default function Ssh() {
  const [host, setHost] = useSetting('SshTerminal_host', '')
  const [port, setPort] = useSetting('SshTerminal_port', 22)
  const [user, setUser] = useSetting('SshTerminal_user', '')
  const [password, setPassword] = useState('')
  const [state, setState] = useState<'off' | 'connecting' | 'on'>('off')
  const box = useRef<HTMLDivElement>(null), term = useRef<Terminal>(undefined), fit = useRef<FitAddon>(undefined), open = useRef<{ id: string; stop: AbortController }>(undefined)
  useEffect(() => {
    const own = xtermDocument()
    const t = new Terminal({ documentOverride: own.document, fontSize: 13, fontFamily: token('font.mono'), cursorBlink: true, screenReaderMode: true, theme: { background: token('terminal.shell'), foreground: token('terminal.shellText') } })
    const f = new FitAddon()
    t.loadAddon(f)
    own.opening(() => t.open(box.current!))
    term.current = t
    fit.current = f
    t.onData((data) => { if (open.current) void services.call('ssh.write', { id: open.current.id, data }).catch(() => {}) })
    t.onResize(({ cols, rows }) => { if (open.current) void services.call('ssh.size', { id: open.current.id, columns: Math.max(2, cols), rows }).catch(() => {}) })
    const sizes = new ResizeObserver(() => { f.fit() })
    sizes.observe(box.current!)
    return () => {
      sizes.disconnect()
      open.current?.stop.abort()
      t.dispose()
      own.dispose()
    }
  }, [])

  const connect = async (): Promise<void> => {
    const t = term.current!, now = { id: crypto.randomUUID(), stop: new AbortController() }
    const at = { host: host.trim(), port, user: user.trim() }, known = readSetting(keyOf(at.host, port), '')
    open.current = now
    setState('connecting')
    t.reset()
    try {
      fit.current?.fit()
      await services.call('ssh.open', { id: now.id, ...at, password, ...(known ? { hostKey: known } : {}), columns: Math.max(2, t.cols), rows: t.rows }, {
        signal: now.stop.signal,
        onProgress: (p) => {
          if ('key' in p) return writeSetting(keyOf(at.host, at.port), p.key)
          if (open.current !== now) return
          setState('on')
          t.write(p.data)
        },
      })
      t.write('\r\n[The shell has ended]\r\n')
    } catch (e) {
      if (now.stop.signal.aborted) return
      if (e instanceof Error && e.message.includes(KEY_CHANGED)) {
        if (!(await confirm({ title: 'Another computer answers', text: `${KEY_CHANGED}. It was installed anew, or another computer has its address. The password was not sent.`, action: 'Trust the new one', danger: true }))) return
        writeSetting(keyOf(at.host, at.port), null)
        return connect()
      }
      void showError('SSH Terminal', e)
    } finally {
      if (open.current === now) {
        open.current = undefined
        setState('off')
      }
    }
  }
  const stop = () => {
    open.current?.stop.abort()
    open.current = undefined
    setState('off')
  }
  const on = state !== 'off', ready = host.trim() !== '' && user.trim() !== ''
  useEffect(() => { if (state === 'on') term.current?.focus() }, [state])
  return (
    <div className="col g8" style={{ height: '100%' }}>
      <Card>
        <div className="fx g8 wrap">
          <Field onCard aria-label="Host" placeholder="Host" width={190} value={host} onChange={setHost} disabled={on} />
          <NumberField onCard aria-label="Port" width={90} value={port} onChange={setPort} min={1} max={65535} decimals={0} disabled={on} />
          <Field onCard aria-label="User name" placeholder="User name" width={130} value={user} onChange={setUser} disabled={on} />
          <Field onCard type="password" aria-label="Password" placeholder="Password" width={150} value={password} onChange={setPassword} disabled={on} onKeyDown={(e) => { if (e.key === 'Enter' && ready) void connect() }} />
          {on ? <Button onClick={stop}>Disconnect</Button> : <Button variant="primary" disabled={!ready} onClick={() => void connect()}>Connect</Button>}
        </div>
      </Card>
      <div ref={box} aria-label="Shell" style={{ flex: '1 1 340px', minHeight: 340, padding: 8, background: css('terminal.shell'), borderRadius: 'var(--r3)', overflow: 'hidden' }} />
      <Bar status={state === 'on' ? `Connected to ${host}` : on ? `Connecting to ${host}` : 'Not connected'} tone={state === 'on' ? 'good' : on ? 'caution' : 'off'} />
    </div>
  )
}
