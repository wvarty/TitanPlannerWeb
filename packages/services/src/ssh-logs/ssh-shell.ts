/** TP Utilities/SSHTerminal.cs: a shell with a terminal's size, on the computers the logs come from. */
import type { sshMethods } from '@tgcs/core/api/services-ssh.ts'
import { KEY_CHANGED } from '@tgcs/core/api/services-ssh-logs.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import ssh2, { type ClientChannel } from 'ssh2'
import { sshConfig } from './ssh-logs.ts'

export function sshHandlers(): Handlers<typeof sshMethods> {
  const shells = new Map<string, ClientChannel>()
  return {
    'ssh.open': async (p, { signal, progress }) => {
      signal.throwIfAborted()
      const client = new ssh2.Client()
      let refused = false, stopped = () => undefined as void
      try {
        await new Promise<void>((resolve, reject) => {
          stopped = () => reject(signal.reason as Error)
          signal.addEventListener('abort', stopped, { once: true })
          client.on('error', (e) => reject(refused ? new Error(KEY_CHANGED) : e.level === 'client-authentication' ? new Error('The user name or the password was refused') : e))
          client.on('close', () => reject(new Error('The connection was closed')))
          client.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => finish(prompts.map(() => p.password)))
          client.on('ready', () => client.shell({ term: 'xterm-256color', cols: p.columns, rows: p.rows }, (e, shell) => {
            if (e) return reject(e)
            shells.set(p.id, shell)
            shell.on('data', (data: Buffer) => progress({ data: new Uint8Array(data) }))
            shell.stderr.on('data', (data: Buffer) => progress({ data: new Uint8Array(data) }))
            // "exit" typed there: the end, and no failure
            shell.on('close', () => resolve())
          }))
          client.connect(sshConfig(p, (key) => {
            refused = p.hostKey !== undefined && p.hostKey !== key
            if (!refused) progress({ key })
            return !refused
          }))
        })
      } finally {
        signal.removeEventListener('abort', stopped)
        shells.delete(p.id)
        client.end()
      }
    },
    'ssh.write': ({ id, data }) => void shells.get(id)?.write(data),
    'ssh.size': ({ id, columns, rows }) => shells.get(id)?.setWindow(rows, columns, 0, 0),
  }
}
