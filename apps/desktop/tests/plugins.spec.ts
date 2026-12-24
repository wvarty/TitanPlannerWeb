import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, go, rail, test as base } from './app.ts'

/** A plugin of two files, one that hangs, and one whose plugin.json is wrong, in the folder before the app starts. */
const test = base
function write(data: string, folder: string, files: Record<string, string>) {
  const at = join(data, 'TitanPlanner', 'plugins', folder)
  mkdirSync(at, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(at, name), text)
}
const orbit = {
  'plugin.json': JSON.stringify({ name: 'Orbit Helper', version: '2.1', author: 'A. Pilot', main: 'index.js', permissions: ['vehicle.send'] }),
  'words.js': 'export const title = "Orbit"\n',
  'index.js': `import { title } from './words.js'
let presses = 0
export default {
  loaded(host) {
    const tab = host.ui.addTab('orbit', title)
    const show = () => tab.set([
      { type: 'value', label: 'Presses', value: presses },
      { type: 'value', label: 'Altitude', value: typeof host.cs.alt },
      { type: 'value', label: 'Satellites', value: host.cs.satcount },
      { type: 'button', label: 'Press', onPress: () => { presses++; show() } },
    ])
    show()
    host.ui.addAction('Orbit Here', async () => { const a = await host.mavlink.command(34, [50]); host.ui.toast('Orbit', a.text) })
    host.ui.addPage('config', 'orbit', 'Orbit Settings', 'none').set([{ type: 'text', text: 'Settings of the orbit' }])
    host.hud.onPaint((ctx, w) => { ctx.fillStyle = '#ff00ff'; ctx.fillRect(w / 2 - 20, 60, 40, 12) })
    host.hud.setIcon('vibe', { text: 'ORBIT', color: '#0f0' })
    host.map.setMarkers('centers', [{ id: 'c', at: { lat: host.cs.lat ?? 0, lng: host.cs.lng ?? 0 }, label: 'Center' }])
    fetch('https://example.com/').then(() => host.log('REACHED THE INTERNET'), () => host.log('no internet'))
  },
}
`,
}
const row = (page: Page, name: string) => page.getByRole('listitem', { name })
test.use({ query: 'fake=1', provokes: /Content Security Policy|violates|example\.com|Failed to fetch/ })

test('Plugins: folder, permissions, tab, action, page, HUD, off again', async ({ started }) => {
  test.setTimeout(90_000)
  const { page, userData } = started
  write(userData, 'orbit', orbit)
  write(userData, 'hangs', { 'plugin.json': '{"name":"Hangs"}', 'index.js': 'export default { loaded() { for (;;) ; } }' })
  write(userData, 'wrong', { 'plugin.json': '{"name":"Wrong","permissions":["all"]}' })
  const said: string[] = []
  page.on('console', (m) => said.push(m.text()))
  await page.keyboard.press('ControlOrMeta+p')
  await expect(page.getByRole('dialog', { name: 'Plugins' })).toBeVisible()
  await expect(row(page, 'Shortcuts')).toContainText('Running')
  // a fresh install, as TP's: what TP ships runs; the ports of upstream's examples, which it no longer ships, wait to be turned on.
  // HUD Items is no plugin any more: it is in the HUD's menu itself, as in TP
  for (const name of ['generator', 'Shortcuts']) await expect(row(page, name)).toContainText('Running')
  await expect(row(page, 'HUD')).toHaveCount(0)
  for (const name of ['Button change', 'LED Control', 'mass Control', 'Multiple positions', 'Small stuff', 'Latency Tracker']) await expect(row(page, name)).toContainText('Off')
  await expect(page.getByText('One plugin couldn’t be read')).toBeVisible()
  // nothing of someone else's runs before it was agreed to
  await expect(row(page, 'Orbit Helper')).toContainText('Off')
  await row(page, 'Orbit Helper').getByRole('checkbox').click({ force: true })
  await expect(page.getByText('Send commands, modes and messages to vehicles').last()).toBeVisible()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Orbit Helper')).toContainText('Running')
  await page.screenshot({ path: test.info().outputPath('manager.png') })

  // one that never answers: the app goes on, and it is stopped
  await row(page, 'Hangs').getByRole('checkbox').click({ force: true })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Hangs')).toContainText('Stopped: hung', { timeout: 25_000 })
  await page.getByRole('button', { name: 'Errors' }).click()
  await expect(page.getByRole('dialog', { name: 'Errors' })).toContainText('did not answer')
  await page.getByRole('button', { name: 'OK' }).click()
  await page.getByRole('dialog', { name: 'Plugins' }).getByRole('button', { name: 'Close' }).click()

  await page.getByRole('tab', { name: 'Orbit', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: 'Orbit' })).toContainText('Altitudenumber')
  // it never changes, so it only comes with the vehicle's first values
  await expect(page.getByRole('tabpanel', { name: 'Orbit' })).toContainText('Satellites18')
  await page.getByRole('button', { name: 'Press', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: 'Orbit' })).toContainText('Presses1')
  await expect(page.locator('.pl-marker')).toContainText('Center')
  const pink = () => page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('canvas')!, d = window.devicePixelRatio
    const p = c.getContext('2d')?.getImageData((c.width / 2) | 0, 66 * d, 1, 1).data
    return p ? [p[0], p[1], p[2]] : []
  })
  await expect.poll(pink).toEqual([255, 0, 255])
  await page.screenshot({ path: test.info().outputPath('fly.png') })
  await page.getByRole('tab', { name: 'Actions' }).click()
  await page.getByRole('combobox', { name: 'Action' }).click()
  await page.getByRole('option', { name: 'Orbit Here' }).click()
  await page.getByRole('button', { name: 'Do Action' }).click()
  await expect(page.getByText('Sent to the fake').last()).toBeVisible()
  expect(said.some((t) => t.includes('no internet'))).toBe(true)
  expect(said.some((t) => t.includes('REACHED'))).toBe(false)

  // a page a plugin adds to TP's CONFIG is in SETUP, under Plugins
  await go(page, 'SETUP')
  const section = page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'Plugins', exact: true })
  if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
  await page.getByRole('button', { name: 'Orbit Settings' }).click()
  await expect(page.getByText('Settings of the orbit')).toBeVisible()

  await page.keyboard.press('ControlOrMeta+p')
  await row(page, 'Orbit Helper').getByRole('checkbox').click({ force: true })
  await expect(row(page, 'Orbit Helper')).toContainText('Off')
  await page.getByRole('dialog', { name: 'Plugins' }).getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: 'Orbit Settings' })).toHaveCount(0)
  await go(page, 'FLY')
  await expect(page.getByRole('tab', { name: 'Orbit' })).toHaveCount(0)
})

test('HUD Items hides a part of the HUD, and the app’s own plugins are in the map’s menu', async ({ started }) => {
  const { page } = started
  const hud = page.locator('canvas').first()
  const zones = page.getByRole('button', { name: 'Vibration' })
  await expect(zones).toHaveCount(1)
  await hud.click({ button: 'right', position: { x: 150, y: 200 } })
  await page.getByRole('menuitem', { name: 'HUD Items' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Vibration' }).click()
  await expect(zones).toHaveCount(0)
  // light and narrow
  await (await rail(page)).getByRole('button', { name: 'Use the light theme' }).click()
  await page.setViewportSize({ width: 900, height: 640 })
  await page.keyboard.press('ControlOrMeta+p')
  await expect(row(page, 'LED Control')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('light.png') })
})
