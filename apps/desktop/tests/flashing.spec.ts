/** Nothing cuts short a radio's firmware without a question: the whole app, its link host, and a made-up SiK radio behind a TCP port. */
import { createServer } from 'node:net'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication } from '@playwright/test'
import { FakeRadio, ihex } from '../../../packages/core/test/sik/fake-radio.ts'
import { closedPort, expect, launch, openSetup, test } from './app.ts'

test.use({ query: '' })

/** How often the question was asked; it is answered with `answer`. */
const asked = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)
const answer = (app: ElectronApplication, response: number) => app.evaluate(({ dialog }, r) => {
  const g = globalThis as unknown as { asked: string[] }
  g.asked ??= []
  dialog.showMessageBox = ((...a: unknown[]) => {
    g.asked.push((a.at(-1) as { message: string }).message)
    return Promise.resolve({ response: r, checkboxChecked: false })
  }) as typeof dialog.showMessageBox
}, response)

test('while a radio is written to: quitting, closing and reloading ask, and serial ports stay closed', async ({ started: { app, page, userData } }) => {
  test.setTimeout(120_000)
  const radio = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP')
  const image = new TextEncoder().encode('HM-TRP'.padEnd(2000, '.'))
  let hold = false
  const held: (() => void)[] = []
  const server = createServer((s) => {
    radio.out = (b) => void s.write(b)
    s.on('error', () => undefined).on('data', (d: Buffer) => {
      const take = () => {
        radio.portBaud = radio.mode === 'bootloader' ? 115200 : radio.baud
        radio.take(new Uint8Array(d))
      }
      // once it writes, it takes nothing more until the test lets it
      if (hold && radio.flash.size > 0) held.push(take)
      else take()
    })
  })
  const port = await closedPort()
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  try {
    const file = join(userData, 'radio.ihx')
    await writeFile(file, ihex(image))
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
    await answer(app, 0)
    await openSetup(page)
    await page.getByRole('button', { name: /^Sik Radio$/i }).click()
    await page.getByRole('combobox', { name: 'Port' }).click()
    await page.getByRole('option', { name: 'A TCP address' }).click()
    await page.getByLabel('Address and port').fill(`127.0.0.1:${port}`)
    await page.getByRole('button', { name: 'Upload From a File...' }).click()
    await page.getByRole('button', { name: 'Write firmware' }).click({ timeout: 30_000 })
    hold = true
    await expect.poll(() => radio.flash.size, { timeout: 60_000 }).toBeGreaterThan(0)
    await page.evaluate(() => { (window as unknown as { same: boolean }).same = true })

    const times = async (n: number) => expect.poll(async () => (await asked(app)).length).toBe(n)
    await app.evaluate(({ app: a }) => a.quit())
    await times(1)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
    await times(2)
    expect((await asked(app))[0]).toBe('A board or radio is being flashed.')
    // a link by hand, as from the command line of a second start
    await app.evaluate(({ app: a }) => a.emit('second-instance', {}, [], '', { args: ['-port', '/dev/tgcs-none', '-baud', '57600'], folder: '/' }))
    await expect(page.getByText('Serial ports can be opened when it is done.')).toBeVisible()
    // Playwright waits for ever for a reload that was held back, so from here on main looks at the page
    const inPage = <T>(code: string) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(c) as Promise<unknown>, code) as Promise<T>
    await inPage('void location.reload()')
    await times(3)
    expect(await inPage('window.same')).toBe(true)
    hold = false
    held.splice(0).forEach((f) => f())
    await expect.poll(() => inPage<string>('document.body.innerText'), { timeout: 60_000 }).toContain('The firmware is written.')
    expect(Uint8Array.from({ length: image.length }, (_, k) => radio.flash.get(0x400 + k)!)).toEqual(image)
    // nobody is asked any more: the page goes at once
    expect(await inPage("window.dispatchEvent(new Event('beforeunload', { cancelable: true }))")).toBe(true)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.reload())
    await expect.poll(() => inPage('[String(window.same), document.querySelector(".app") !== null, document.readyState, location.href].join()'), { timeout: 10_000 }).toMatch(/^undefined,true/)
    expect(await asked(app)).toHaveLength(3)
  } finally {
    server.close()
  }
})

test('while the services write to a board the link host keeps off the serial ports, and one who insists may quit', async () => {
  // not the fixture's: that one takes an app that ends for a crash
  const userData = await mkdtemp(join(tmpdir(), 'tgcs-e2e-'))
  await writeFile(join(userData, 'settings.json'), JSON.stringify({ offline: 'True', always_fullscreen: 'False', MainMaximised: 'Normal' }))
  const { app, page, stop } = await launch(userData, '')
  await page.locator('.app').waitFor()
  const flash = (on: boolean) => app.evaluate((_, busy) => (globalThis as unknown as { tgcsHosts: { services: { onFlashing(b: boolean): void } } }).tgcsHosts.services.onFlashing(busy), on)
  const open = () => app.evaluate(({ app: a }) => a.emit('second-instance', {}, [], '', { args: ['-port', '/dev/tgcs-none'], folder: '/' }))
  await answer(app, 0)
  await flash(true)
  await open()
  await expect(page.getByText('Serial ports can be opened when it is done.')).toBeVisible()
  await page.keyboard.press('Escape')
  await flash(false)
  await open()
  await expect(page.getByRole('alertdialog').or(page.getByRole('dialog'))).toContainText('/dev/tgcs-none')
  await expect(page.getByText('Serial ports can be opened when it is done.')).toHaveCount(0)
  await flash(true)
  await app.evaluate(({ app: a }) => a.quit())
  await expect.poll(async () => (await asked(app)).length).toBe(1)
  await answer(app, 1)
  const gone = new Promise((done) => app.process().once('exit', done))
  await app.evaluate(({ app: a }) => a.quit()).catch(() => undefined)
  // Electron's process stays for the test's debugger until that lets go
  await app.close().catch(() => undefined)
  expect(await gone).toBe(0)
  await stop().catch(() => undefined)
  await rm(userData, { recursive: true, force: true })
})
