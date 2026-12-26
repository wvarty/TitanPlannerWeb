/** Against an SSH server of our own, which serves a folder of this computer. */
import { KEY_CHANGED, type SshPlace } from '@tgcs/core/api/services-ssh-logs.ts'
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { sshLogsHandlers } from '../src/ssh-logs/ssh-logs.ts'
import { sshServer, type SshServer } from './ssh-server.ts'

const FLIGHT = join(import.meta.dirname, '../../../testdata/logs/copter-flight.bin')
const remote = mkdtempSync(join(tmpdir(), 'tgcs-ssh-')), local = mkdtempSync(join(tmpdir(), 'tgcs-ssh-'))
let server: SshServer
let place: SshPlace
const handlers = sshLogsHandlers(local)
const ctx = (signal = new AbortController().signal) => ({ signal, progress: () => undefined })
beforeAll(async () => {
  copyFileSync(FLIGHT, join(remote, '3.BIN'))
  writeFileSync(join(remote, '4.bin'), Buffer.alloc(5000, 1))
  writeFileSync(join(remote, 'LASTLOG.TXT'), '4')
  server = await sshServer(remote)
  place = { host: '127.0.0.1', port: server.port, user: 'user', password: 'edi:son', folder: '/logs/' }
})
beforeEach(() => { server.slow = 0 })
afterAll(async () => {
  await server.close()
  for (const d of [remote, local]) rmSync(d, { recursive: true, force: true })
})

it('lists the logs, and downloads them whole, named after their first fix', async () => {
  const { hostKey, logs } = await handlers['sshLogs.list'](place, ctx())
  expect(hostKey).toMatch(/^SHA256:[\w+/]{43}$/)
  expect(logs.map((l) => l.name).sort()).toEqual(['3.BIN', '4.bin'])
  const { files } = await handlers['sshLogs.download']({ ...place, hostKey, logs: logs.sort((a, b) => a.name.localeCompare(b.name)) }, ctx())
  expect(files[0]).toMatch(/[\\/]\d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.bin$/)
  expect(readFileSync(files[0]!).equals(readFileSync(FLIGHT))).toBe(true)
  // nothing can be read of this one: it keeps its name
  expect(files[1]).toBe(join(local, '4.bin'))
  expect(readdirSync(local).filter((f) => f.endsWith('.part'))).toEqual([])
})
it('erases the logs it is given, and no other', async () => {
  for (const f of ['8.bin', '9.bin']) writeFileSync(join(remote, f), 'x')
  await handlers['sshLogs.erase']({ ...place, names: ['8.bin'] }, ctx())
  const left = readdirSync(remote)
  expect(left).toContain('9.bin')
  expect(left).not.toContain('8.bin')
  rmSync(join(remote, '9.bin'))
})
it('a wrong password and a folder that is not there are said', async () => {
  await expect(handlers['sshLogs.list']({ ...place, password: 'no' }, ctx())).rejects.toThrow('The user name or the password was refused')
  await expect(handlers['sshLogs.list']({ ...place, folder: '/else' }, ctx())).rejects.toThrow('/else')
})
it('another key is refused before the password is sent', async () => {
  const before = server.passwords.length
  await expect(handlers['sshLogs.list']({ ...place, hostKey: 'SHA256:other' }, ctx())).rejects.toThrow(KEY_CHANGED)
  expect(server.passwords.length).toBe(before)
})
it('cancelled, it stops and leaves no part behind', async () => {
  for (const f of readdirSync(local)) rmSync(join(local, f))
  server.slow = 60
  const stop = new AbortController()
  const going = handlers['sshLogs.download']({ ...place, logs: [{ name: '3.BIN', size: statSync(FLIGHT).size }] }, { signal: stop.signal, progress: () => setTimeout(() => stop.abort(), 10) })
  await expect(going).rejects.toThrow()
  await new Promise((r) => setTimeout(r, 200))
  expect(readdirSync(local)).toEqual([])
})
