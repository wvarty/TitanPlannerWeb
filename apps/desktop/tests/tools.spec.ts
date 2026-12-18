/** The Tools window opens every tool in it; the Swarm tab, a formation and the LRH Dashboard on made-up vehicles. */
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, shot, test } from './app.ts'
import type { Page } from '@playwright/test'

const POWERS = [95, 85, 81, 80, 84, 93, 108, 130, 160]
/** a made-up aircraft with 200 Wh */
const PPS = ['Airspeed (m/s),Range (km),Endurance (h),Total Drag (N),Efficiency (Wh/km),Power (W),,AUW,Stall Speed,Cruise Speed,Prop,Motor',
  ...POWERS.map((w, i) => [10 + i * 2, (200 / w) * (10 + i * 2) * 3.6, 200 / w, 3, w / (10 + i * 2) / 3.6, w].join(',') + (i === 0 ? ',,3.9,9,16,13x8,2820' : ''))].join('\n')

const openTools = async (page: Page) => {
  await page.getByRole('button', { name: 'FLY' }).first().waitFor()
  await page.keyboard.press('ControlOrMeta+f')
  const tools = page.getByRole('dialog', { name: 'Tools' })
  await expect(tools.getByRole('textbox', { name: 'Search tools' })).toBeFocused()
  return tools
}

test.describe('one quad', () => {
  test.use({ query: 'fake=1&flown=1' })
  test('the Tools window is searched by the keys, and shows the sensors', async ({ started: { page } }) => {
    const tools = await openTools(page)
    await expect(tools.getByRole('status')).toHaveText(/^\d+ tools$/)
    await shot(page, 'tools')
    await page.keyboard.type('qnh')
    await expect(tools.getByRole('status')).toHaveText(/^1 of \d+$/)
    await expect(tools.getByRole('button', { name: 'Set: Set QNH' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tools.getByRole('textbox', { name: 'Search tools' })).toHaveValue('')
    await page.keyboard.type('nothing at all')
    await expect(tools.getByText('No tools match “nothing at all”.')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(tools).toBeHidden()
  })

  test('every tool opens with no error', async ({ started: { app, page } }) => {
    test.setTimeout(300_000)
    // a tool that asks for a file is told no
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: true, filePaths: [] })
      dialog.showSaveDialog = () => Promise.resolve({ canceled: true, filePath: '' })
    })
    const problems: string[] = []
    page.on('pageerror', (e) => problems.push(e.message))
    const tools = await openTools(page)
    const names = await tools.locator('.tool button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') ?? ''))
    expect(names.length).toBeGreaterThan(40)
    const others = page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({ hasNot: page.locator('.tools-list') })
    for (const name of names) {
      const button = tools.getByRole('button', { name, exact: true })
      if (await button.isDisabled()) throw new Error(`${name} is disabled while connected`)
      await button.click({ timeout: 5000 }).catch((e: unknown) => { throw new Error(`${name} can't be pressed: ${String(e).slice(0, 1500)}`) })
      await others.first().waitFor({ timeout: 2000 }).catch(() => undefined)
      await page.waitForTimeout(200)
      const failed = page.getByRole('dialog').filter({ hasText: /Something went wrong|is not a function|Cannot read/ })
      if (await failed.count()) problems.push(`${name}: ${(await failed.first().innerText()).slice(0, 300)}`)
      // whatever it opened is closed again, and nothing is agreed to
      for (let i = 0; i < 8 && (await others.count()); i++) {
        const close = others.last().getByRole('button', { name: /^(Cancel|No|OK|Close.*)$/ }).first()
        await close.click({ timeout: 3000 }).catch(() => page.keyboard.press('Escape'))
        await page.waitForTimeout(200)
      }
      if (await others.count()) throw new Error(`${name}: its window does not close: ${(await others.first().innerText()).slice(0, 200)}`)
      if (!(await tools.isVisible())) await openTools(page)
    }
    expect(problems).toEqual([])
  })

  test('the small tools do what they say', async ({ started: { page } }) => {
    const tools = await openTools(page)
    await tools.getByRole('button', { name: 'Decode: Decode Hex Packet' }).click()
    const ask = page.getByRole('dialog', { name: 'Decode Hex Packet' })
    await ask.getByRole('textbox').fill('fd0500001a0c1')
    await ask.getByRole('button', { name: 'Decode' }).click()
    await expect(page.getByText("This isn't a whole MAVLink packet.")).toBeVisible()
    await page.getByRole('button', { name: 'OK' }).click()
    await tools.getByRole('button', { name: 'Open: Proximity' }).click()
    const proximity = page.getByRole('dialog', { name: 'Proximity' })
    await expect(proximity.getByRole('status')).toHaveText(/Nothing is seen|Nearest/)
    await proximity.getByRole('button', { name: /^Larger radius/ }).click()
    await expect(proximity.getByText('5.5 m', { exact: true }).first()).toBeVisible()
    await shot(page, 'proximity')
  })

  test('the LRH Dashboard is live, and shows a PPS export', async ({ started: { app, page } }) => {
    await page.getByRole('button', { name: 'FLY' }).first().waitFor()
    await page.keyboard.press('ControlOrMeta+l')
    const lrh = page.getByRole('dialog', { name: 'LRH Dashboard' })
    await expect(lrh.locator('[data-stat="Battery"]')).toHaveText(/\d+%/)
    await expect(lrh.getByRole('figure')).toHaveCount(8)
    await page.waitForTimeout(3000)
    await shot(page, 'lrh-live')
    const file = join(tmpdir(), `tpn-pps-${process.pid}.csv`)
    writeFileSync(file, PPS)
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
    await lrh.getByRole('button', { name: 'Load PPS' }).click()
    await expect(lrh.getByText(/^PPS: tpn-pps-/)).toBeVisible()
    await lrh.getByRole('tab', { name: 'Bingo' }).click()
    await expect(lrh.getByRole('table')).toBeVisible()
    await shot(page, 'lrh-bingo')
    await lrh.getByRole('tab', { name: 'PPS' }).click()
    await expect(lrh.getByText('Power vs Airspeed')).toBeVisible()
    await shot(page, 'lrh-pps')
  })
})

test.describe('three vehicles', () => {
  test.use({ query: 'fake=3' })
  test('the Swarm tab tells those ticked, and shows what each answered', async ({ started: { page } }) => {
    await page.getByRole('tab', { name: 'Dashboard' }).waitFor()
    await page.getByRole('button', { name: 'Add a tab' }).first().click()
    await page.getByRole('menuitem', { name: 'Swarm', exact: true }).or(page.getByRole('menuitemcheckbox', { name: 'Swarm', exact: true })).first().click()
    await page.getByRole('checkbox', { name: 'Tick all' }).click()
    await expect(page.getByText('3 ticked')).toBeVisible()
    await page.getByRole('button', { name: 'Arm', exact: true }).last().click()
    const ask = page.getByRole('alertdialog').or(page.getByRole('dialog')).last()
    await expect(ask.getByText(/The motors can turn/)).toBeVisible()
    await ask.getByRole('button', { name: 'Arm' }).click()
    await expect(page.locator('.swarm-list tbody td:last-child', { hasText: /^Arm($|: )/ })).toHaveCount(3)
    // the Stacked Orbit is in the tab too, with the same ticks, for planes only
    const orbit = page.getByRole('region', { name: 'Stacked Orbit' })
    await expect(orbit.getByRole('checkbox', { name: /^1 / })).toBeChecked()
    await expect(orbit.getByRole('checkbox', { name: /^2 / })).toBeDisabled()
    await expect(orbit.getByRole('button', { name: 'Send Stacked Orbit' })).toBeDisabled()
    await shot(page, 'swarm')
  })
  test('the map draws the other vehicles at half opacity', async ({ started: { page } }) => {
    await page.getByRole('tab', { name: 'Dashboard' }).waitFor()
    const drawn = await page.evaluate(async () => {
      const seen: Record<string, number> = {}
      const proto = CanvasRenderingContext2D.prototype
      const fillText = proto.fillText
      proto.fillText = function (this: CanvasRenderingContext2D, ...a: Parameters<typeof fillText>) {
        if (/^[123]$/.test(a[0]) && a[2] === 36) seen[a[0]] = this.globalAlpha
        return fillText.apply(this, a)
      }
      for (let i = 0; i < 50 && Object.keys(seen).length < 3; i++) await new Promise((r) => setTimeout(r, 100))
      return seen
    })
    expect(drawn).toEqual({ 1: 1, 2: 0.5, 3: 0.5 })
  })
  test('a formation is laid out, started and stopped', async ({ started: { page } }) => {
    const tools = await openTools(page)
    await tools.getByRole('button', { name: 'Open: Formation' }).click()
    const w = page.getByRole('dialog', { name: 'Formation' })
    const right = w.getByRole('spinbutton', { name: / Right$/ }).or(w.getByRole('textbox', { name: / Right$/ })).first()
    await expect(right).toHaveValue(/^10/)
    const point = w.locator('[data-point]').nth(1)
    const box = (await point.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 15)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + 80, { steps: 5 })
    await page.mouse.up()
    await expect(right).not.toHaveValue(/^10(\.0)?$/)
    await w.getByRole('button', { name: 'Start' }).click()
    await expect(w.getByText('Following the leader')).toBeVisible()
    await shot(page, 'formation')
    await w.getByRole('button', { name: 'Stop' }).click()
    await expect(w.getByText('Stopped. Nothing more is sent.')).toBeVisible()
  })
})
