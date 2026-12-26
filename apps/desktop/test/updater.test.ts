import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newest, packCode } from '../src/main/code.ts'
import { updateAddress, Updater, type UpdaterOptions } from '../src/main/updater.ts'

it('a packaged app looks at the repository’s releases, as TP’s app.config has its own; the build may say another, and one from source or under a test has none', () => {
  const releases = 'https://github.com/Titan-Dynamics/TitanGCS/releases'
  expect(updateAddress('', true, false)).toBe(releases)
  expect(updateAddress('https://example.com/releases', true, false)).toBe('https://example.com/releases')
  expect([updateAddress('', false, false), updateAddress('', true, true), updateAddress('', false, true)]).toEqual(['', '', ''])
  // GitHub's layout, which TP's addresses have too: UpdateLocationVersion and BetaUpdateLocationVersion
  expect(`${releases}/latest/download/version.txt`).toBe('https://github.com/Titan-Dynamics/TitanPlanner/releases/latest/download/version.txt'.replace('TitanPlanner', 'TitanGCS'))
  expect(`${releases}/download/development-build/version.txt`).toBe('https://github.com/Titan-Dynamics/TitanPlanner/releases/download/development-build/version.txt'.replace('TitanPlanner', 'TitanGCS'))
})

let dir: string
let server: Server
let address: string
const served = new Map<string, string | Buffer>()
const asked: string[] = []
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tgcs-update-'))
  served.clear()
  asked.length = 0
  server = createServer((q, r) => {
    asked.push(q.url!)
    const body = served.get(q.url!)
    if (body === undefined) r.writeHead(404).end()
    else r.writeHead(200, { 'Content-Length': Buffer.byteLength(body) }).end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  address = `http://127.0.0.1:${(server.address() as { port: number }).port}/releases`
})
afterEach(() => {
  server.close()
  rmSync(dir, { recursive: true, force: true })
})
const release = (where: 'latest/download' | 'download/development-build', version: string, files: Record<string, string | Buffer> = {}, changes = '') => {
  const at = (n: string, body: string | Buffer) => served.set(`/releases/${where}/${n}`, body)
  at('version.txt', `${version}\n`)
  at('ChangeLog.txt', changes)
  at('checksums.txt', Object.entries(files).map(([n, b]) => `${createHash('sha256').update(b).digest('hex')}  ${n}\n`).join(''))
  for (const [n, b] of Object.entries(files)) at(n, b)
}
const restarts: (string | undefined)[] = []
const updater = (o: Partial<UpdaterOptions> = {}) => {
  restarts.length = 0
  return new Updater({ address: () => address, version: '0.2.0', folder: join(dir, 'update'), fetch, platform: 'linux', arch: 'x64', installed: undefined, restart: (p) => restarts.push(p), ...o })
}
const never = new AbortController().signal

describe('the updater (TP Update.cs)', () => {
  it('is off without an address, and asks nobody', async () => {
    await expect(updater({ address: () => ' ' }).check(false)).rejects.toThrow('This build has no address to get updates from')
    await expect(updater({ address: () => 'http://example.invalid/releases' }).check(false)).rejects.toThrow('only taken over https')
    expect(asked).toEqual([])
  })
  it('offers a newer release with its latest changes', async () => {
    release('latest/download', '0.3.0', {}, 'Titan Planner\n* One (1111111)\n* Two (2222222)\n')
    expect(await updater().check(false)).toEqual({ running: 'Running 0.2.0. The latest release is 0.3.0.', offered: { version: '0.3.0', dev: false, changes: ['Two', 'One'], page: `${address}/latest` } })
  })
  it('follows the development builds or the releases, never both', async () => {
    release('latest/download', '0.5.0.101')
    release('download/development-build', '0.5.0.100')
    const offered = async (version: string, dev: boolean) => (await updater({ version }).check(dev)).offered
    // on development: each new build of it, and not the release that was made of the one it has
    expect(await offered('0.5.0.99', true)).toMatchObject({ version: '0.5.0.100', dev: true })
    expect(await offered('0.5.0.100', true)).toBeUndefined()
    // on releases: the next one, by its run's number alone, whatever development has
    for (const version of ['0.4.0', '0.5.0', '0.5.0.90']) expect(await offered(version, false)).toMatchObject({ version: '0.5.0.101', dev: false })
    release('download/development-build', '0.5.0.102')
    expect(await offered('0.5.0.101', false)).toBeUndefined()
    expect(await offered('0.5.0.100', true)).toMatchObject({ version: '0.5.0.102', dev: true })
    served.delete('/releases/download/development-build/version.txt')
    expect(await offered('0.5.0.100', true)).toBeUndefined()
  })
  it('says so when the host answers something else', async () => {
    release('latest/download', '<html>sign in</html>')
    await expect(updater().check(false)).rejects.toThrow('Invalid version information')
    served.clear()
    await expect(updater().check(false)).rejects.toThrow('answered 404 for version.txt')
  })
  it('downloads, checks, and puts an AppImage in place of the old one', async () => {
    const body = Buffer.alloc(300_000, 7)
    release('latest/download', '0.3.0', { 'TitanGCS-0.3.0-linux-x86_64.AppImage': body })
    const installed = join(dir, 'app.AppImage')
    writeFileSync(installed, 'old')
    const u = updater({ installed })
    await u.check(false)
    const progress: number[] = []
    expect((await u.download(never, (p) => progress.push(p.percent))).install).toBe(true)
    expect(progress[0]).toBe(-1)
    expect(restarts).toEqual([]) // nothing happens until it is asked for
    await u.install()
    expect(readFileSync(installed).equals(body)).toBe(true)
    expect(restarts).toEqual([installed])
  })
  it('keeps nothing of a download that does not match its checksum', async () => {
    release('latest/download', '0.3.0', { 'a.AppImage': 'right' })
    served.set('/releases/latest/download/a.AppImage', 'wrong')
    const u = updater({ installed: join(dir, 'app.AppImage') })
    await u.check(false)
    await expect(u.download(never, () => undefined)).rejects.toThrow("doesn't match the update's checksum")
    expect(readdirSync(join(dir, 'update'))).toEqual([])
    await expect(u.install()).rejects.toThrow('has not been downloaded')
  })
  it('gets the code alone while Electron is the same, a copy that cannot replace itself too', async () => {
    const body = await packCode([{ name: 'main.mjs', body: Buffer.from('new') }]), app = { shell: 'aaaaaaaaaaaa', version: '0.2.0' }, folder = join(dir, 'app')
    release('latest/download', '0.3.0.7', { 'a.AppImage': 'whole', 'TitanGCS-0.3.0.7-linux-x64-code-aaaaaaaaaaaa.br': body, 'TitanGCS-0.3.0.7-mac-x64-code-aaaaaaaaaaaa.br': 'x' })
    const u = updater({ code: { folder, app, running: '' } })
    expect(await u.replaceable()).toBe(true)
    await u.check(false)
    expect(await u.replaceable()).toBe(true)
    expect((await u.download(never, () => undefined)).install).toBe(true)
    await u.install()
    expect(newest(folder, app)).toBe(join(folder, '0.3.0.7'))
    expect(readFileSync(join(folder, '0.3.0.7', 'main.mjs'), 'utf8')).toBe('new')
    expect(restarts).toEqual([undefined])
    // with another Electron it is the whole package, which this copy can't put in place
    const other = updater({ code: { folder, app: { ...app, shell: 'bbbbbbbbbbbb' }, running: '' } })
    await other.check(false)
    expect(await other.replaceable()).toBe(false)
    expect((await other.download(never, () => undefined)).file).toMatch(/a\.AppImage$/)
  })
  it('opens the app again after an update of the code on Windows, where no installer does', async () => {
    const body = await packCode([{ name: 'main.mjs', body: Buffer.from('new') }]), app = { shell: 'aaaaaaaaaaaa', version: '0.2.0' }
    release('latest/download', '0.3.0.7', { 'a-setup.exe': 'whole', 'TitanGCS-0.3.0.7-win-x64-code-aaaaaaaaaaaa.br': body })
    const by: unknown[] = []
    const u = updater({ platform: 'win32', installed: join(dir, 'T.exe'), code: { folder: join(dir, 'app'), app, running: '' }, restart: (_, who = 'app') => by.push(who) })
    await u.check(false)
    expect((await u.download(never, () => undefined)).file).toMatch(/\.br$/)
    await u.install()
    expect(by).toEqual(['app'])
  })
  it('tells a copy that cannot replace itself apart', async () => {
    release('latest/download', '0.3.0', { 'a.AppImage': 'x' })
    const u = updater()
    await u.check(false)
    expect((await u.download(never, () => undefined)).install).toBe(false)
    await expect(u.install()).rejects.toThrow("can't replace itself")
  })
  describe.runIf(process.platform === 'darwin')('on macOS', () => {
    const bundle = (folder: string, text: string, signed: boolean) => {
      const app = join(folder, 'T.app')
      mkdirSync(join(app, 'Contents', 'MacOS'), { recursive: true })
      writeFileSync(join(app, 'Contents', 'Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>T</string><key>CFBundleIdentifier</key><string>test.t</string></dict></plist>')
      writeFileSync(join(app, 'Contents', 'MacOS', 'T'), `#!/bin/sh\necho ${text}\n`)
      chmodSync(join(app, 'Contents', 'MacOS', 'T'), 0o755)
      if (signed) execFileSync('/usr/bin/codesign', ['-s', '-', '--force', app], { stdio: 'ignore' })
      return app
    }
    const pack = (text: string, signed: boolean) => {
      const folder = mkdtempSync(join(dir, 'pack-'))
      execFileSync('/usr/bin/ditto', ['-ck', '--keepParent', bundle(folder, text, signed), join(folder, 'z.zip')])
      return readFileSync(join(folder, 'z.zip'))
    }
    const says = (app: string) => execFileSync(join(app, 'Contents', 'MacOS', 'T')).toString().trim()
    it('swaps the app, and leaves the old one when the new one is not whole', async () => {
      mkdirSync(join(dir, 'Applications'))
      const installed = bundle(join(dir, 'Applications'), 'old', true)
      const u = updater({ platform: 'darwin', arch: 'arm64', installed })
      release('latest/download', '0.3.0', { 'T-0.3.0-mac-arm64.zip': pack('unsigned', false) })
      await u.check(false)
      await u.download(never, () => undefined)
      await expect(u.install()).rejects.toThrow('codesign')
      expect(says(installed)).toBe('old')
      release('latest/download', '0.3.1', { 'T-0.3.1-mac-arm64.zip': pack('new', true) })
      await u.check(false)
      await u.download(never, () => undefined)
      await u.install()
      expect(says(installed)).toBe('new')
      expect(readdirSync(join(dir, 'Applications'))).toEqual(['T.app'])
      expect(existsSync(installed)).toBe(true)
    })
  })
})
