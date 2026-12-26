/** TP Log/LogDownloadscp.cs, over SFTP as there. */
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import { KEY_CHANGED, type SshLog, type SshPlace, type sshLogsMethods } from '@tgcs/core/api/services-ssh-logs.ts'
import { openLog, validPosition } from '@tgcs/core/logs/index.ts'
import { createHash } from 'node:crypto'
import { mkdir, rename, rm } from 'node:fs/promises'
import { join, posix } from 'node:path'
import ssh2, { type ConnectConfig, type SFTPWrapper } from 'ssh2'
import { FileSource } from '../logs/source.ts'

const CONNECT_MS = 15_000
const pause = () => new Promise<void>((r) => void setImmediate(r))

/** How this app connects over SSH. `accept` hears the computer's key before the password is sent. */
export const sshConfig = (p: Pick<SshPlace, 'host' | 'port' | 'user' | 'password'>, accept: (key: string) => boolean): ConnectConfig => ({
  host: p.host, port: p.port, username: p.user, password: p.password, tryKeyboard: true, readyTimeout: CONNECT_MS, keepaliveInterval: 5000,
  hostVerifier: (key: Buffer) => accept(`SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`),
})
/** Connects, does it and leaves again, however it ends. */
async function withSftp<T>(place: SshPlace, signal: AbortSignal, run: (sftp: SFTPWrapper, hostKey: string) => Promise<T>): Promise<T> {
  signal.throwIfAborted()
  const client = new ssh2.Client()
  let hostKey = ''
  let refused = false
  let stopped = () => undefined as void
  try {
    // a link that drops, or Cancel, ends whatever is being waited for
    const gone = new Promise<never>((_, reject) => {
      stopped = () => reject(signal.reason as Error)
      signal.addEventListener('abort', stopped, { once: true })
      client.on('error', (e) => reject(refused ? new Error(KEY_CHANGED) : e.level === 'client-authentication' ? new Error('The user name or the password was refused') : e))
      client.on('close', () => reject(new Error('The connection was closed')))
    })
    gone.catch(() => undefined)
    const sftp = new Promise<SFTPWrapper>((resolve, reject) => {
      client.on('ready', () => client.sftp((e, s) => (e ? reject(e) : resolve(s))))
      // some servers ask for the password as a question
      client.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => finish(prompts.map(() => place.password)))
      client.connect(sshConfig(place, (key) => {
        hostKey = key
        refused = place.hostKey !== undefined && place.hostKey !== key
        return !refused
      }))
    })
    return await Promise.race([gone, sftp.then((s) => run(s, hostKey))])
  } finally {
    signal.removeEventListener('abort', stopped)
    client.end()
  }
}

/** When the log's first GPS fix was, as TP names its file; undefined without one. */
async function firstFix(path: string, signal: AbortSignal): Promise<string | undefined> {
  const source = await FileSource.open(path)
  try {
    const log = await openLog(source, 'log.bin', { signal, pause })
    if (log.bootTime === undefined) return undefined
    for (const r of log.of('GPS')) {
      if (r.number('Status') < 3 || !validPosition(r.number('Lat'), r.number('Lng'))) continue
      const d = new Date(log.bootTime + r.timeMs)
      const two = (n: number) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`
    }
  } catch {
    // it is kept under its own name, for who wants to look at it
    signal.throwIfAborted()
  } finally {
    await source.close()
  }
  return undefined
}
/** A name of another computer's can be none here. */
const safe = (name: string) => name.replace(/[\\/:*?"<>|]/g, '-').replace(/^\.+/, '')

export function sshLogsHandlers(logDir: string): Handlers<typeof sshLogsMethods> {
  return {
    'sshLogs.list': (p, { signal, progress }) => {
      progress({ percent: -1, text: `Connecting to ${p.host}` })
      return withSftp(p, signal, async (sftp, hostKey) => {
        const files = await new Promise<{ filename: string; attrs: { size: number; mtime: number } }[]>((ok, no) => sftp.readdir(p.folder, (e, list) => (e ? no(new Error(`${p.folder}: ${e.message}`)) : ok(list))))
        const logs: SshLog[] = files.filter((f) => /\.bin$/i.test(f.filename)).map((f) => ({ name: f.filename, size: f.attrs.size, modified: f.attrs.mtime * 1000 }))
        return { hostKey, logs: logs.sort((a, b) => b.modified - a.modified || b.name.localeCompare(a.name, 'en', { numeric: true })) }
      })
    },
    'sshLogs.download': async (p, { signal, progress }) => {
      await mkdir(logDir, { recursive: true })
      const total = p.logs.reduce((n, l) => n + l.size, 0)
      const files: string[] = []
      await withSftp(p, signal, async (sftp) => {
        let before = 0
        for (const [i, l] of p.logs.entries()) {
          signal.throwIfAborted()
          const part = join(logDir, `${safe(l.name)}.part`)
          const text = `Downloading ${l.name}${p.logs.length > 1 ? ` (${i + 1} of ${p.logs.length})` : ''}`
          let told = 0
          const tell = (came: number) => {
            if (Date.now() - told < 100) return
            told = Date.now()
            progress({ percent: total ? ((before + came) * 100) / total : -1, text })
          }
          tell(0)
          const coming = new Promise<void>((ok, no) => sftp.fastGet(posix.join(p.folder, l.name), part, { step: tell }, (e) => (e ? no(new Error(`${l.name}: ${e.message}`)) : ok())))
          let stop = () => undefined as void
          try {
            await Promise.race([coming, new Promise<never>((_, no) => {
              stop = () => no(signal.reason as Error)
              signal.addEventListener('abort', stop, { once: true })
            })])
            const name = await firstFix(part, signal)
            const to = join(logDir, name ? `${name}.bin` : safe(l.name))
            // the same log downloaded again takes the place of its copy
            await rename(part, to)
            files.push(to)
          } catch (e) {
            coming.catch(() => undefined)
            await rm(part, { force: true }).catch(() => undefined)
            throw e
          } finally {
            signal.removeEventListener('abort', stop)
          }
          before += l.size
        }
      })
      return { files }
    },
    'sshLogs.erase': (p, { signal, progress }) => withSftp(p, signal, async (sftp) => {
      for (const [i, name] of p.names.entries()) {
        signal.throwIfAborted()
        progress({ percent: (i * 100) / p.names.length, text: `Erasing ${name}` })
        await new Promise<void>((ok, no) => sftp.unlink(posix.join(p.folder, name), (e) => (e ? no(new Error(`${name}: ${e.message}`)) : ok())))
      }
    }),
  }
}
