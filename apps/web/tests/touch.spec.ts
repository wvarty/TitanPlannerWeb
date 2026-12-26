/** The app on a phone and a tablet, with a made-up vehicle. */
import { expect, shot, test } from './app.ts'
import { slide } from './touch.ts'

const sizes = { phone: [412, 915], 'phone on its side': [915, 412], tablet: [1280, 800], 'tablet upright': [800, 1280], 'small tablet': [960, 600] } as const
for (const [name, [width, height]] of Object.entries(sizes)) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })
    test('every screen is within reach, nothing runs off it, and what is pressed is large enough', async ({ app: { page, url, errors } }) => {
      await page.goto(`${url}?fake=1&quiet=1`)
      const foot = page.getByRole('navigation', { name: 'Screens' })
      await foot.waitFor()
      await expect(page.locator('[data-part="vehicle-state"]')).toContainText('Auto')
      for (const screen of ['FLY', 'PLAN', 'SETUP', 'TOOLS', ...(name.startsWith('phone') ? ['MORE'] : ['HELP'])]) {
        await foot.getByRole('button', { name: screen, exact: true }).tap()
        await page.waitForTimeout(500)
        const wrong = await page.evaluate(() => {
          const out: string[] = []
          if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide`)
          for (const b of document.querySelectorAll<HTMLElement>('.tbar button, .tfoot button, .trow button, .tmap, .tmore, .tcard')) {
            const r = b.getBoundingClientRect()
            if (r.width > 0 && (r.width < 44 || r.height < 44)) out.push(`${b.className} "${b.textContent}" is ${Math.round(r.width)} × ${Math.round(r.height)}`)
          }
          return out
        })
        expect(wrong, screen).toEqual([])
        await shot(page, `touch-${name}-${screen}`)
      }
      expect(errors.filter((e) => !e.includes('The fake vehicle does not do') && !e.includes('404'))).toEqual([])
    })
  })
}
test.describe('commands', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true })
  test('a mode goes at the end of the slide, and not when it is let go sooner, taken away or canceled', async ({ app: { page, url } }) => {
    await page.goto(`${url}?fake=1&quiet=1`)
    const state = page.locator('[data-part="vehicle-state"]'), rtl = page.getByRole('button', { name: 'RTL', exact: true })
    await expect(state).toContainText('Auto')
    await rtl.tap()
    await slide(page, 'Slide to RTL', 0.8)
    await slide(page, 'Slide to RTL', 1, 'cancel')
    await page.waitForTimeout(500)
    await expect(state).toContainText('Auto')
    await page.locator('[data-part="command-row"]').getByRole('button', { name: 'Cancel' }).tap()
    await expect(page.getByRole('button', { name: 'Slide to RTL' })).toHaveCount(0)
    await expect(state).toContainText('Auto')
    await rtl.tap()
    await slide(page, 'Slide to RTL')
    await expect(state).toContainText('RTL')
    // Loiter stops it: one tap
    await page.getByRole('button', { name: 'Loiter', exact: true }).tap()
    await expect(state).toContainText('Loiter')
  })
})
test('with a mouse it is the desktop’s, also in a small window', async ({ app: { page } }) => {
  await expect(page.locator('html')).toHaveAttribute('data-form', 'desktop')
  await expect(page.locator('.tfoot')).toHaveCount(0)
})
