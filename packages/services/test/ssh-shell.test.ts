import { KEY_CHANGED } from '@tgcs/core/api/services-ssh-logs.ts'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { sshHandlers } from '../src/ssh-logs/ssh-shell.ts'
import { sshServer } from './ssh-server.ts'

it('opens a shell, types in it, changes its size, and ends with it', async () => {
  const server = await sshServer(tmpdir()), ssh = sshHandlers()
  try {
    const at = { id: 'a', host: '127.0.0.1', port: server.port, user: 'user', password: 'edi:son', columns: 80, rows: 24 }
    let text = '', key = ''
    const progress = (p: { key: string } | { data: Uint8Array }) => { if ('key' in p) key = p.key; else text += Buffer.from(p.data).toString() }
    const ctx = (signal = new AbortController().signal) => ({ signal, progress })
    const ended = ssh['ssh.open'](at, ctx())
    await expect.poll(() => text).toContain('user@companion')
    expect(server.size).toBe('80x24')
    await ssh['ssh.write']({ id: 'a', data: 'ls -l\r' }, ctx())
    await expect.poll(() => text).toContain('You typed ls -l')
    await ssh['ssh.size']({ id: 'a', columns: 120, rows: 30 }, ctx())
    await expect.poll(() => server.size).toBe('120x30')
    await ssh['ssh.write']({ id: 'a', data: 'exit\r' }, ctx())
    await ended
    expect(key).toMatch(/^SHA256:/)

    const before = server.passwords.length
    await expect(ssh['ssh.open']({ ...at, hostKey: 'SHA256:another' }, ctx())).rejects.toThrow(KEY_CHANGED)
    expect(server.passwords).toHaveLength(before)
    await expect(ssh['ssh.open']({ ...at, hostKey: key, password: 'wrong' }, ctx())).rejects.toThrow('refused')
    const stop = new AbortController(), open = ssh['ssh.open']({ ...at, hostKey: key }, ctx(stop.signal))
    text = ''
    await expect.poll(() => text).toContain('user@companion')
    stop.abort()
    await expect(open).rejects.toThrow()
  } finally { await server.close() }
})
