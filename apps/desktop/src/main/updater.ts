/**
 * Looks for a new version, gets it and puts it in place. TP Utilities/Update.cs. The app's own code alone where Electron is still the
 * same (code.ts), else the whole package; TP gets the files that changed (UpdateDownload.cs). The address is that of a releases page as GitHub has it:
 * <address>/latest/download/version.txt, and <address>/download/development-build/version.txt for Dev updates.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { access, chmod, constants, copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ImportProgress, UpdateCheck } from '@tgcs/core/api/platform.ts'
import { codeFor, compareVersions, isVersion, packageFor, parseChangeLog, parseChecksums } from '@tgcs/core/updates/release.ts'
import { installCode, type Installed } from './code.ts'
import { repository } from '@tgcs/core/api/webview.ts'

/**
 * Where updates come from: this repository's releases, as TP's are written into its app.config (UpdateLocationVersion and
 * BetaUpdateLocationVersion, the latest release and the development build of Titan-Dynamics/TitanPlanner). The build may say another
 * (`built`: TGCS_UPDATE_URL, which CI sets to the repository it runs in), and the setting `update_url` goes before both. One that is
 * run from source, or by a test, has none: it is not the package an update would replace, and a test asks nothing of the internet.
 */
export const updateAddress = (built: string, packaged: boolean, tested: boolean): string => built || (packaged && !tested ? `${repository}/releases` : '')

export interface UpdaterOptions {
  /** the releases page; '' turns updates off */
  address: () => string
  version: string
  /** where downloads are kept */
  folder: string
  fetch: typeof fetch
  platform?: string
  arch?: string
  /** what is running, when it can be replaced: the .app folder, the installed .exe, the .AppImage */
  installed: string | undefined
  /** where the app's own code is kept, the installed app, and the folder of the code that runs; undefined from source */
  code?: { folder: string; app: Installed; running: string } | undefined
  /** starts the new one when this one is gone */
  restart: (program?: string, by?: 'app' | 'installer') => void
}
const quiet = 30_000

export class Updater {
  readonly #o: UpdaterOptions
  #offer: { base: string; version: string } | undefined
  /** what the offered version is got with */
  #pick: { name: string; sum: string; code: boolean } | undefined
  #ready: { file: string; code: boolean; version: string } | undefined
  constructor(o: UpdaterOptions) {
    this.#o = o
  }

  #address(): string {
    const address = this.#o.address().trim().replace(/\/+$/, '')
    if (!address) throw new Error('This build has no address to get updates from. New versions are installed by hand.')
    const { protocol, hostname } = new URL(address)
    // what is downloaded is run
    if (protocol !== 'https:' && !(protocol === 'http:' && hostname === '127.0.0.1')) throw new Error(`Updates are only taken over https, not from ${address}`)
    return address
  }
  async #text(url: string): Promise<string> {
    const r = await this.#o.fetch(url, { signal: AbortSignal.timeout(quiet) })
    if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status} for ${url.split('/').pop()}`)
    return r.text()
  }
  async #version(base: string): Promise<string> {
    const v = (await this.#text(`${base}/version.txt`)).split('\n')[0]!.trim()
    if (!isVersion(v)) throw new Error('Unable to check for updates: Invalid version information from server.')
    return v
  }

  /**
   * Update.CheckForUpdate and DescribeRunningBuild. `dev`: development builds are followed, and only those: the release that is made of one
   * would end it, where Titan Planner offers whichever is newer. Otherwise the releases alone.
   */
  async check(dev: boolean): Promise<UpdateCheck> {
    const address = this.#address()
    const { version } = this.#o
    const stable = `${address}/latest/download`
    const development = `${address}/download/development-build`
    const release = await this.#version(stable)
    const isDev = compareVersions(version, release) > 0
    const behind = compareVersions(version, release) < 0
    const base = dev ? development : stable
    // there may be no development build
    const newest = dev ? await this.#version(development).catch(() => undefined) : release
    const offered = newest !== undefined && compareVersions(newest, version) > 0 ? newest : undefined
    const running = `Running ${isDev ? 'development build ' : ''}${version}. ${isDev ? 'Newer than the latest release.' : behind ? `The latest release is ${release}.` : 'This is the latest release.'}`
    if (offered === undefined) {
      this.#offer = undefined
      return { running }
    }
    this.#pick = undefined
    if (this.#offer?.version !== offered) this.#ready = undefined
    this.#offer = { base, version: offered }
    const changes = parseChangeLog(await this.#text(`${base}/ChangeLog.txt`).catch(() => ''), 5)
    return { running, offered: { version: offered, dev, changes, page: dev ? `${address}/tag/development-build` : `${address}/latest` } }
  }

  async #choose(): Promise<{ name: string; sum: string; code: boolean }> {
    const offer = this.#offer
    if (!offer) throw new Error('Check for updates first')
    if (this.#pick) return this.#pick
    const { platform = process.platform, arch = process.arch, code } = this.#o
    const sums = parseChecksums(await this.#text(`${offer.base}/checksums.txt`))
    const small = code && codeFor(sums.keys(), platform, arch, code.app.shell), name = small ?? packageFor(sums.keys(), platform, arch)
    if (!name) throw new Error(`Version ${offer.version} has no package for this computer`)
    return (this.#pick = { name, sum: sums.get(name)!, code: small !== undefined })
  }

  async download(signal: AbortSignal, onProgress: (p: ImportProgress) => void): Promise<{ install: boolean; file: string }> {
    const offer = this.#offer
    if (!offer) throw new Error('Check for updates first')
    const { folder } = this.#o
    onProgress({ text: 'Getting the list of files', percent: -1 })
    const { name, sum, code } = await this.#choose()
    await rm(folder, { recursive: true, force: true })
    await mkdir(folder, { recursive: true })
    const file = join(folder, name)
    const temp = `${file}.new`
    const hash = createHash('sha256')
    // it may take long, but not be silent long
    const silent = new AbortController()
    let timer = setTimeout(() => silent.abort(), quiet)
    try {
      const r = await this.#o.fetch(`${offer.base}/${encodeURIComponent(name)}`, { signal: AbortSignal.any([signal, silent.signal]) })
      if (!r.ok || !r.body) throw new Error(`The server answered ${r.status} for ${name}`)
      const size = Number(r.headers.get('content-length')) || 0
      let [got, shown] = [0, 0]
      const mb = (n: number) => (n / 1e6).toFixed(0)
      await pipeline(Readable.fromWeb(r.body as never), async function* (parts: AsyncIterable<Uint8Array>) {
        for await (const part of parts) {
          clearTimeout(timer)
          timer = setTimeout(() => silent.abort(), quiet)
          hash.update(part)
          got += part.length
          if (Date.now() - shown > 100) {
            shown = Date.now()
            onProgress({ text: size ? `${mb(got)} of ${mb(size)} MB` : `${mb(got)} MB`, percent: size ? (got / size) * 100 : -1 })
          }
          yield part
        }
      }, createWriteStream(temp))
      if (hash.digest('hex') !== sum) throw new Error(`${name} doesn't match the update's checksum`)
      await rename(temp, file)
    } catch (e) {
      if (silent.signal.aborted) throw new Error(`Nothing arrived for ${quiet / 1000} s`, { cause: e })
      throw e
    } finally {
      clearTimeout(timer)
      await rm(temp, { force: true })
    }
    this.#ready = { file, code, version: offer.version }
    return { install: await this.replaceable(), file }
  }
  /** Whether this copy can put the offered version in place by itself; before one is offered, whether there is any it could. */
  async replaceable(): Promise<boolean> {
    if (this.#o.code && (!this.#offer || (await this.#choose().catch(() => undefined))?.code)) return true
    return this.#whole()
  }
  async #whole(): Promise<boolean> {
    const { installed } = this.#o
    if (installed === undefined) return false
    return access(dirname(installed), constants.W_OK).then(() => true, () => (this.#o.platform ?? process.platform) === 'win32') // the installer asks for what it needs
  }

  async install(): Promise<void> {
    const { installed, platform = process.platform, restart, code } = this.#o
    const file = this.#ready?.file
    if (!file || !existsSync(file)) throw new Error('The update has not been downloaded')
    if (this.#ready!.code) {
      await installCode(await readFile(file), code!.folder, this.#ready!.version, code!.app, code!.running)
      return restart(platform === 'linux' ? installed : undefined)
    }
    if (!(await this.#whole()) || installed === undefined) throw new Error(`This copy can't replace itself. Install ${file} by hand.`)
    if (platform === 'win32') {
      // electron-builder's installer: waits for the app to be gone, keeps the folder it is in, and starts it again
      const child = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' })
      await new Promise<void>((done, fail) => child.once('spawn', done).once('error', fail))
      child.unref()
      return restart(undefined, 'installer')
    }
    if (platform === 'linux') {
      await chmod(file, 0o755)
      const next = `${installed}.new`
      await copyFile(file, next)
      await rename(next, installed)
      return restart(installed)
    }
    const beside = await mkdtemp(join(dirname(installed), '.titangcs-update-'))
    try {
      await run('/usr/bin/ditto', ['-xk', file, beside])
      const app = (await readdir(beside)).find((n) => n.endsWith('.app'))
      if (!app) throw new Error('The update has no app in it')
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', join(beside, app)])
      const old = join(beside, 'old')
      await rename(installed, old)
      await rename(join(beside, app), installed).catch(async (e: unknown) => {
        await rename(old, installed)
        throw e
      })
    } finally {
      // not Node's rm: Electron's takes the old app's app.asar for a folder, and fails. What stays behind is no reason not to go on
      await run('/bin/rm', ['-rf', beside]).catch((e: unknown) => console.warn('The old version was not removed', e))
    }
    restart()
  }
}
const run = (program: string, args: string[]) => new Promise<void>((done, fail) => {
  const child = spawn(program, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let said = ''
  child.stderr.on('data', (d: Buffer) => (said += d.toString()))
  child.once('error', fail).once('close', (code) => (code === 0 ? done() : fail(new Error(`${program} failed: ${said.trim() || `code ${code}`}`))))
})
