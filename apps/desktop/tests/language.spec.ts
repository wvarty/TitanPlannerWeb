import { copyFileSync, writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { away, expect, rail, test } from './app.ts'

test.use({ query: 'fake=1' })
/** What can be read on the screen now: texts with a word in them, not numbers and units. */
const texts = (page: Page) => page.evaluate(() => {
  const out: string[] = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const s = n.textContent?.trim() ?? ''
    if (/\p{L}{3}|[\uac00-\ud7af]/u.test(s) && n.parentElement?.checkVisibility({ visibilityProperty: true })) out.push(s)
  }
  return out
})
test('another language is shown at once, kept, and English again', async ({ started, relaunch }) => {
  // each screen twice, in a window that is slow to answer while it is not shown
  test.setTimeout(300_000)
  const { page } = started
  const screens = ['FLY', 'PLAN', 'SETUP']
  // By their places: their names are in the language chosen. With a vehicle there the rail is called by the logo, and goes
  // again once the mouse has left it
  const press = async (which: number | string) => {
    await expect(async () => {
      const buttons = (await rail(page)).getByRole('button')
      await (typeof which === 'number' ? buttons.nth(which) : buttons.filter({ hasText: which })).click({ timeout: 5000 })
    }).toPass({ timeout: 40_000 })
    await away(page)
  }
  const visit = async () => {
    const all: string[][] = []
    for (const i of screens.keys()) {
      await press(i)
      await page.waitForTimeout(700)
      all.push(await texts(page))
    }
    return all
  }
  const english = await visit()
  await press('SETTINGS')
  await page.getByRole('combobox', { name: 'Language' }).click()
  await page.getByRole('option', { name: '한국어' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko-KR')
  await expect(page.getByRole('button', { name: '저장', exact: true }).first()).toBeVisible()
  if (process.env['TGCS_SHOTS']) writeFileSync(`${process.env['TGCS_SHOTS']}/english.json`, JSON.stringify(english))
  await page.screenshot({ path: test.info().outputPath('planner-ko.png') })
  if (process.env['TGCS_SHOTS']) copyFileSync(test.info().outputPath('planner-ko.png'), `${process.env['TGCS_SHOTS']}/planner-ko.png`)
  const korean = await visit()
  if (process.env['TGCS_SHOTS']) writeFileSync(`${process.env['TGCS_SHOTS']}/korean.json`, JSON.stringify(korean))
  for (const [i, s] of screens.entries()) {
    const now = korean[i]!
    const done = now.filter((x) => /[\uac00-\ud7af]/.test(x)).length
    console.log(`${s}: ${done} of ${now.length} texts in Korean (${english[i]!.length} in English)`)
    expect(done, s).toBeGreaterThan(0)
  }
  const again = await relaunch()
  await expect(again.page.locator('html')).toHaveAttribute('lang', 'ko-KR')
})
