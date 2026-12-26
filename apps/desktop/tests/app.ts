import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test as base, type ElectronApplication, type Locator, type Page, type TestInfo } from '@playwright/test'

export interface Started { app: ElectronApplication; page: Page; userData: string; stop(): Promise<void>; /** what main wrote, to show when a test fails */ output(): string }
export interface Options { /** given on the command line */ args: string[]; env: Record<string, string>; /** console errors the test provokes */ provokes: RegExp | undefined; query: string; settings: Record<string, string> }
const root = join(import.meta.dirname, '..')

export async function launch(userData: string, query: string, o: { args?: string[]; env?: Record<string, string> } = {}): Promise<Started> {
  // the runner's own variables would reach Electron: ELECTRON_RUN_AS_NODE makes it plain Node
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env
  // a build of its own: scripts/e2e.ts
  const dist = process.env['TGCS_DIST']
  // a packaged app instead: TGCS_APP is its program (scripts/package.ts)
  const packaged = process.env['TGCS_APP']
  const options = { ...(packaged && { executablePath: packaged }), args: [...(packaged ? [] : [dist ? join(dist, 'main.mjs') : '.']), ...(o.args ?? [])], cwd: root, env: { ...env, TGCS_TEST: '1', TGCS_USER_DATA: userData, TGCS_QUERY: query, ...o.env } as Record<string, string> }
  // Once more where the program could not be started at all: Linux's ETXTBSY, which a fresh CI machine gives the first
  // ones, and "Process failed to launch". An app that starts and fails fails both times.
  const app = await _electron.launch(options).catch(async (e: unknown) => {
    if (!/Process failed to launch|ETXTBSY/.test(String(e))) throw e
    console.warn('Electron did not start; once more:', String(e).split('\n')[0])
    await new Promise((r) => setTimeout(r, 1000))
    return _electron.launch(options)
  })
  const main = app.process()
  let stderr = '', all = ''
  main.stderr?.on('data', (d: Buffer) => (stderr += d.toString(), all += d.toString()))
  main.stdout?.on('data', (d: Buffer) => (all += d.toString()))
  let stopping = false
  const exited = once(main, 'exit').then(([code]: (number | null)[]) => {
    if (!stopping || code) throw new Error(`The app ended by itself or with an error, code ${code}\n${stderr}`)
  })
  exited.catch(() => undefined) // it is looked at in stop()
  const stop = async () => {
    if (stopping) return
    if (main.exitCode === null && main.signalCode === null) {
      stopping = true
      const late = setTimeout(() => main.kill('SIGKILL'), 5000) // nothing is left running
      await app.close().catch(() => undefined)
      await exited.finally(() => clearTimeout(late))
    } else await exited
  }
  try {
    return { app, page: await app.firstWindow(), userData, stop, output: () => all }
  } catch (e) {
    await stop()
    throw e
  }
}
/** The built app with its own settings, and nothing from the internet. `query` is the page's: `fake=1` puts a made-up quad behind it, and no test needs a vehicle. */
export const test = base.extend<Options & { started: Started; relaunch: () => Promise<Started> }>({
  query: ['fake=0', { option: true }],
  args: [[], { option: true }],
  env: [{}, { option: true }],
  settings: [{}, { option: true }],
  provokes: [undefined, { option: true }],
  started: async ({ query, settings, provokes, args, env }, use, info) => {
    const userData = await mkdtemp(join(tmpdir(), 'tgcs-e2e-'))
    await writeFile(join(userData, 'settings.json'), JSON.stringify({ offline: 'True', always_fullscreen: 'False', MainMaximised: 'Normal', MainWidth: '1440', MainHeight: '900', ...settings }))
    const started = await launch(userData, query, { args, env })
    const problems: string[] = []
    started.page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    started.page.on('pageerror', (e) => problems.push(String(e)))
    try {
      await started.page.locator('.app').waitFor()
      await use(started)
    } finally {
      await started.stop().finally(() => rm(userData, { recursive: true, force: true }))
      if (info.status !== info.expectedStatus) await keepOutput(started, info, problems)
    }
    expect.soft(problems.filter((p) => /Content Security Policy|Warning:|Worker failed|is not a|Cannot read/.test(p) && !provokes?.test(p))).toEqual([])
  },
  relaunch: async ({ started, query, env }, use) => {
    const again: Started[] = []
    await use(async () => {
      await started.stop()
      again.push(await launch(started.userData, query, { env }))
      return again.at(-1)!
    })
    for (const a of again) await a.stop()
  },
})
export { expect }

/** A failed test's evidence beside its results, which CI keeps: what main wrote, and the page's errors; the end of both in the log too. */
export async function keepOutput(started: Started, info: TestInfo, problems: string[] = []): Promise<void> {
  const text = `${started.output()}\n--- the page's errors\n${problems.join('\n')}\n`
  await writeFile(info.outputPath('app-output.txt'), text).catch(() => undefined)
  console.log(`--- ${info.title}: the app's last output\n${text.split('\n').slice(-40).join('\n')}`)
}

/** The tests CI runs (`--grep @smoke`): starting, connecting, the safety questions, writes to the vehicle and each
 * main area once, all quick on a runner without a graphics card. The rest run here: `pnpm test:e2e`. */
export const SMOKE = { tag: '@smoke' }

/** The left bar. With a vehicle there it comes in over the page while the mouse is on the logo. */
export async function rail(page: Page): Promise<Locator> {
  const bar = page.getByRole('navigation', { name: 'Screens' }), logo = page.getByRole('button', { name: 'Show the screens' })
  // with a vehicle there it lies over the page: a press on the logo calls it, until a press outside or the mouse leaves it
  if (await logo.isVisible() && !await bar.isVisible()) await logo.click()
  await expect(bar).toBeVisible()
  return bar
}
/** Away from the rail, which lies over the page while a vehicle is there, until it has gone. */
export async function away(page: Page): Promise<void> {
  await page.mouse.move(400, 3)
  if (await page.evaluate(() => innerWidth >= 900 && document.querySelector('.app[data-reveal="hover"]') !== null)) await expect(page.getByRole('navigation', { name: 'Screens' })).toBeHidden({ timeout: 15_000 })
}
/** Light or dark, by the rail's button. The rail can leave while the last change still spreads: it is called again then. */
export async function look(page: Page, name: 'light' | 'dark'): Promise<void> {
  await expect(async () => {
    await (await rail(page)).getByRole('button', { name: `Use the ${name} theme` }).click({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  await expect(page.locator('html')).toHaveAttribute('data-theme', name)
}
/**
 * Opens a screen by its button in the rail. 'CONFIG' is TP's: the section Software of SETUP, which it opens. 'SETTINGS' is the
 * Titan GCS page, which has the button at the rail's foot.
 */
export async function go(page: Page, screen: string): Promise<void> {
  const config = screen === 'CONFIG'
  await expect(async () => {
    await (await rail(page)).getByRole('button', { name: config ? 'SETUP' : screen, exact: true }).click({ timeout: 10_000 })
  }).toPass({ timeout: 40_000 })
  await away(page)
  if (!config) return
  const section = page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'Software', exact: true })
  await expect(section).toBeVisible()
  if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
  await expect(section).toHaveAttribute('aria-expanded', 'true')
}
/** A size of page whatever the screen is. */
export async function resize(page: Page, width: number, height: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
}
/**
 * A picture for people to look at, not something a test checks: one that does not come in 10 s is left out with a word in
 * the log and the test goes on. The first one on a fresh CI machine without a graphics card can wait for ever.
 */
export const shot = (page: Page, name: string): Promise<void> => page.screenshot({ animations: 'disabled', timeout: 10_000, path: join(root, 'test-results', 'shots', `${name}.png`) })
  .then(() => undefined, (e: unknown) => console.warn(`No screenshot ${name}: ${String(e).split('\n')[0]}`))

/** A port on this computer that nothing listens on. */
/** Adds a link over the network in the Connection panel, which is open, as a person does. */
export async function addLink(page: Page, kind: 'TCP' | 'UDP', address: string | number): Promise<void> {
  await page.getByRole('button', { name: 'Add link' }).click()
  await page.getByRole('menuitem', { name: new RegExp(`^${kind}(?! client)`) }).click()
  const card = page.getByRole('region', { name: `New ${kind} link` }).last()
  await expect(card.locator('input').first()).toBeFocused()
  // a host and its port have a field each
  const text = String(address), both = /^(.*):(\d+)$/.exec(text)
  if (kind === 'TCP') await card.getByLabel('TCP host').fill(both?.[1] ?? text)
  if (kind === 'UDP' || both) await card.getByLabel(`${kind} port`).fill(both?.[2] ?? text)
  await card.getByRole('button', { name: `Connect by ${kind}` }).click()
}
export async function closedPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  await new Promise((done) => server.close(done))
  if (address === null || typeof address === 'string') throw new Error('No port')
  return address.port
}

/** In the page: calls a process over a port of its own, `page.evaluate(call, ['desktop', 'window.popOut', {…}])`. The wire is core/src/rpc. */
export const call = async ([name, m, p]: readonly [string, string, object]): Promise<unknown> => {
  const port = await new Promise<MessagePort>((done) => {
    addEventListener('message', (e: MessageEvent<{ type?: string; name?: string }>) => e.data.type === 'tgcs:port' && e.data.name === name && done(e.ports[0]!))
    postMessage('tgcs:ready')
  })
  const answer = new Promise((done, fail) => {
    // the app itself asks on the same port
    port.onmessage = ({ data }: MessageEvent<{ t: string; id?: number; r?: unknown; e?: { message: string } }>) => {
      if (data.id !== 987_654) return
      if (data.t === 'res') done(data.r)
      if (data.t === 'err') fail(new Error(data.e?.message))
    }
  })
  port.postMessage({ t: 'req', id: 987_654, m, p })
  return answer
}

/** SETUP, with every section of its list open. */
export async function openSetup(page: Page): Promise<void> {
  await go(page, 'SETUP')
  const list = page.getByRole('navigation', { name: 'Setup pages' })
  await list.getByRole('button').first().waitFor()
  for (const closed = list.locator('[aria-expanded=false]'); await closed.count();) await closed.first().click()
}
