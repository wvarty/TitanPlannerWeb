/** The app's windows that are not modal: one asked for again comes back into view, wherever it was left. */
import { expect, test } from './app.ts'
import type { Locator, Page } from '@playwright/test'

test.use({ query: 'fake=1' })

const inView = async (page: Page, w: Locator) => {
  const box = (await w.boundingBox())!
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(size.width)
  expect(box.y + Math.min(box.height, 120)).toBeLessThanOrEqual(size.height)
}

test('EKF Status, moved to a corner and the app made smaller, comes back into view when asked for again', async ({ started: { app, page } }) => {
  // one that opens in the page: Link Stats has a window of its own
  const button = page.getByRole('button', { name: 'EKF Status' })
  await button.click()
  const w = page.getByRole('dialog', { name: 'EKF Status' })
  await expect(w).toBeVisible()
  // to the bottom right, as far as it goes
  const title = (await w.locator('.wt h2').boundingBox())!
  await page.mouse.move(title.x + 10, title.y + 10)
  await page.mouse.down()
  await page.mouse.move(5000, 5000, { steps: 4 })
  await page.mouse.up()
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const [width, height] = win.getSize()
    win.setSize(width! - 400, height! - 300)
  })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(size.width)
  // still on the screen, its title within reach
  const now = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  // within a pixel or two: the window's place is kept to the pixel, its box is not. It is put right as the page hears of its new size
  await expect.poll(async () => (await w.locator('.wt').boundingBox())!.x + 80).toBeLessThanOrEqual(now.width + 2)
  await expect.poll(async () => (await w.locator('.wt').boundingBox())!.y + 40).toBeLessThanOrEqual(now.height + 2)
  // asked for again: the whole window in view
  await button.click()
  await inView(page, w)
  await expect(w).toBeFocused()
})

test('a window that is open but was closed underneath is shown again when asked for', async ({ started: { page } }) => {
  // one that opens in the page: Link Stats has a window of its own
  const button = page.getByRole('button', { name: 'EKF Status' })
  await button.click()
  const w = page.getByRole('dialog', { name: 'EKF Status' })
  await expect(w).toBeVisible()
  // closed by the browser without its close event reaching the app
  await w.evaluate((d: HTMLDialogElement) => {
    d.addEventListener('close', (e) => e.stopImmediatePropagation(), { capture: true, once: true })
    d.close()
  })
  await expect(w).toBeHidden()
  await button.click()
  await expect(w).toBeVisible()
  await inView(page, w)
})
