/** The package itself, as scripts/package.ts starts it: what works from the source and not from an installed app would show here. */
import { expect, test } from './app.ts'

test.skip(!process.env['TPN_APP'], 'for a packaged app: node scripts/package.ts')
test.use({ query: '' })

test('runs from its package, with its native parts and its files', async ({ started: { app, page } }) => {
  const about = await app.evaluate(({ app: a }) => ({ packaged: a.isPackaged, path: a.getAppPath(), name: a.getName(), version: a.getVersion() }))
  expect(about).toMatchObject({ packaged: true, name: 'Titan Planner Next' })
  expect(about.path).toMatch(/app\.asar$/)
  // both processes beside it are up
  await expect.poll(() => app.evaluate(() => {
    const { link, services } = (globalThis as unknown as { tpnHosts: Record<string, { running: boolean }> }).tpnHosts
    return [link!.running, services!.running]
  })).toEqual([true, true])
  // the serial ports come from a native part
  await page.locator('.top .chip.conn').click()
  await expect(page.getByText('Found on this computer')).toBeVisible()
  await expect(page.locator('aside, [role=complementary]').getByText(/Cannot find|native|was not found/i)).toHaveCount(0)
  await page.getByRole('button', { name: 'SITL', exact: true }).click()
  await expect(page.getByText(/error/i)).toHaveCount(0)
})
