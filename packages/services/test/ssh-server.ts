/** An SSH server for tests: serves one folder of this computer as /logs, to user "user" with the password "edi:son". */
import { generateKeyPairSync } from 'node:crypto'
import { closeSync, fstatSync, openSync, readdirSync, readSync, statSync, unlinkSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import ssh2 from 'ssh2'

export interface SshServer { port: number; /** every password it was sent */ passwords: string[]; /** bytes of files it sent */ sent: number; /** ms before each piece */ slow: number; /** the terminal's */ size: string; close(): Promise<void> }
const { STATUS_CODE } = ssh2.utils.sftp
export async function sshServer(remote: string, port = 0): Promise<SshServer> {
  const it: SshServer = { port, passwords: [], sent: 0, slow: 0, size: '', close: () => new Promise((r) => void server.close(() => r())) }
  const key = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'pkcs1', format: 'pem' } }).privateKey
  const server = new ssh2.Server({ hostKeys: [key] }, (client) => {
    client.on('error', () => undefined)
    client.on('authentication', (ctx) => {
      if (ctx.method !== 'password') return ctx.reject(['password'])
      it.passwords.push(ctx.password)
      if (ctx.username === 'user' && ctx.password === 'edi:son') ctx.accept()
      else ctx.reject()
    })
    client.on('ready', () => client.on('session', (accept) => accept().on('pty', (ok, _no, p) => {
      it.size = `${p.cols}x${p.rows}`
      ok()
    }).on('window-change', (_ok, _no, p) => { it.size = `${p.cols}x${p.rows}` }).on('shell', (open) => {
      // says back what is typed; "exit" ends it
      const s = open()
      let line = ''
      s.write('\x1b[32muser@companion\x1b[0m:~$ ')
      s.on('data', (d: Buffer) => {
        s.write(d.toString().replaceAll('\r', '\r\n'))
        line += d.toString()
        if (!line.endsWith('\r')) return
        if (line === 'exit\r') { s.exit(0); s.end(); return }
        s.write(`You typed ${line.trim()}\r\n`)
        line = ''
      })
    }).on('sftp', (open) => {
      const s = open()
      const at = (p: string) => join(remote, p.replace(/^\/logs\/?/, ''))
      const attrs = (f: { size: number; mtimeMs: number; mode: number }) => ({ size: f.size, mtime: Math.floor(f.mtimeMs / 1000), atime: 0, uid: 0, gid: 0, mode: f.mode })
      const files = new Map<number, number>()
      let listed = false
      s.on('OPENDIR', (id, p) => {
        listed = false
        if (p.replace(/\/$/, '') === '/logs') s.handle(id, Buffer.from('dir'))
        else s.status(id, STATUS_CODE.NO_SUCH_FILE)
      })
      s.on('READDIR', (id) => {
        if (listed) return s.status(id, STATUS_CODE.EOF)
        listed = true
        s.name(id, readdirSync(remote).map((filename) => ({ filename, longname: filename, attrs: attrs(statSync(join(remote, filename))) })))
      })
      s.on('OPEN', (id, p) => {
        const fd = openSync(at(p), 'r')
        files.set(fd, fd)
        s.handle(id, Buffer.from([fd]))
      })
      s.on('REMOVE', (id, p) => {
        unlinkSync(at(p))
        s.status(id, STATUS_CODE.OK)
      })
      s.on('FSTAT', (id, h) => s.attrs(id, attrs(fstatSync(h[0]!))))
      s.on('READ', (id, h, offset, length) => {
        const b = Buffer.alloc(length)
        const n = readSync(h[0]!, b, 0, length, offset)
        it.sent += n
        setTimeout(() => (n ? s.data(id, b.subarray(0, n)) : s.status(id, STATUS_CODE.EOF)), it.slow)
      })
      s.on('CLOSE', (id, h) => {
        if (files.delete(h[0]!)) closeSync(h[0]!)
        s.status(id, STATUS_CODE.OK)
      })
    })))
  })
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r))
  it.port = (server.address() as AddressInfo).port
  return it
}
