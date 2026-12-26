import type { Page } from '@playwright/test'

/** What a finger does to a slide: `part` of its way, and let go, or taken off the glass by the system. */
export async function slide(page: Page, name: string, part = 1, end: 'up' | 'cancel' = 'up'): Promise<void> {
  const knob = page.getByRole('button', { name, exact: true })
  await knob.waitFor()
  await page.waitForTimeout(300) // a sheet comes up
  const k = (await knob.boundingBox())!, t = (await knob.locator('xpath=..').boundingBox())!
  const x = k.x + k.width / 2, y = k.y + k.height / 2, way = (t.width - k.width - 2 * (k.x - t.x)) * part
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: at, y }] })
  await touch('touchStart', x)
  for (let i = 1; i <= 8; i++) await touch('touchMove', x + (way * i) / 8 + (part === 1 && i === 8 ? 4 : 0))
  await touch(end === 'up' ? 'touchEnd' : 'touchCancel')
  await cdp.detach()
}
/** A finger held on the map. */
export async function hold(page: Page, x: number, y: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await page.waitForTimeout(900)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}
