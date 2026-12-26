import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { failed, installCode, newest, packCode, trying, unpackCode, works } from '../src/main/code.ts'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tgcs-code-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const app = { shell: 'aa', version: '0.5.0.85' }
const code = (text: string) => packCode([{ name: 'main.mjs', body: Buffer.from(text) }, { name: 'renderer/a/b.js', body: Buffer.alloc(3e5, 7) }, { name: 'empty', body: Buffer.alloc(0) }])
const install = async (version: string, of = app, running = '') => installCode(await code(version), dir, version, of, running)

it('the code is packed and comes out the same, and nothing is written outside its folder', async () => {
  await unpackCode(await code('é'), join(dir, 'x'))
  expect(readFileSync(join(dir, 'x', 'main.mjs'), 'utf8')).toBe('é')
  expect(readFileSync(join(dir, 'x', 'renderer/a/b.js')).equals(Buffer.alloc(3e5, 7))).toBe(true)
  expect(readFileSync(join(dir, 'x', 'empty')).length).toBe(0)
  for (const name of ['../out', '/out', 'a/../../out', 'C:/out', 'a\\..\\out']) await expect(unpackCode(await packCode([{ name, body: Buffer.from('x') }]), join(dir, 'y'))).rejects.toThrow('has a file at')
  expect(readdirSync(dir)).not.toContain('out')
})
it('the newest that was got for this app starts', async () => {
  expect(newest(join(dir, 'none'), app)).toBeUndefined()
  await install('0.5.0.99', app, join(dir, '0.5.0.99'))
  await install('0.5.0.100', app, join(dir, '0.5.0.99'))
  expect(newest(dir, app)).toBe(join(dir, '0.5.0.100'))
  // another package was installed over it: another Electron, or an older or a newer version by hand
  for (const other of [{ ...app, shell: 'bb' }, { ...app, version: '0.5.0.80' }, { ...app, version: '0.6.0.120' }]) expect(newest(dir, other)).toBeUndefined()
  // not whole
  mkdirSync(join(dir, '0.5.0.101'))
  mkdirSync(join(dir, '0.5.0.102.new'))
  expect(newest(dir, app)).toBe(join(dir, '0.5.0.100'))
})
it('one that does not come to run is left for the one before', async () => {
  await install('0.5.0.99')
  await install('0.5.0.100', app, join(dir, '0.5.0.99'))
  const bad = join(dir, '0.5.0.100')
  trying(bad)
  expect(newest(dir, app)).toBe(bad) // once may have been the computer
  works(bad)
  trying(bad)
  expect(newest(dir, app)).toBe(bad)
  trying(bad)
  expect(newest(dir, app)).toBe(join(dir, '0.5.0.99'))
  failed(join(dir, '0.5.0.99'))
  expect(newest(dir, app)).toBeUndefined()
  // got again
  await install('0.5.0.100')
  expect(newest(dir, app)).toBe(bad)
})
it('keeps the one that runs and the new one', async () => {
  for (const v of ['0.5.0.98', '0.5.0.99', '0.5.0.100']) await install(v, app, join(dir, '0.5.0.99'))
  expect(readdirSync(dir).sort()).toEqual(['0.5.0.100', '0.5.0.99'])
  writeFileSync(join(dir, 'bad.br'), 'x')
  await expect(installCode(Buffer.from('not it'), dir, '0.5.0.101', app, '')).rejects.toThrow()
  expect(existsSync(join(dir, '0.5.0.101'))).toBe(false)
})
