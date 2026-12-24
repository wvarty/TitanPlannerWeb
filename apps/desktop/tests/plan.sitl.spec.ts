/** A mission, a fence and a rally point drawn on the PLAN screen, written to ArduPilot and read back from it. */
import { connect, expect, test } from './sitl.ts'
import { go, shot } from './app.ts'

test.setTimeout(300_000)
for (const vehicle of ['copter', 'plane'] as const)
  test.describe(vehicle, () => {
    test.use({ vehicle: { vehicle, speedup: 5 }, settings: { plan_cards_open: 'True' } })
    test('what is drawn is what the vehicle has', async ({ page, sitl }) => {
      await connect(page, sitl)
      await expect(page.getByRole('button', { name: /above home/ })).toBeVisible({ timeout: 60_000 })
      await go(page, 'PLAN')
      await expect(page.getByText(/ASL$/).first()).toBeVisible({ timeout: 90_000 })
      await page.getByRole('button', { name: 'Zoom to' }).click()
      await page.getByRole('menuitem', { name: 'Zoom to Home' }).click()
      await page.waitForTimeout(800)
      const box = (await page.getByRole('application', { name: 'Plan map' }).boundingBox())!
      const click = async (dx: number, dy: number) => {
        await page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy)
        await page.waitForTimeout(100)
      }
      const rows = page.locator('.wp-card')
      const table = () => page.locator('.wp-card').evaluateAll((all) => all.map((r) => [...r.querySelectorAll('input.cell')].map((i) => {
        // the vehicle keeps a place in ten-millionths of a degree
        const { value } = i as HTMLInputElement, id = (i as HTMLElement).dataset['cell']!.split(':')[1]
        return `${id} ${id === 'lat' || id === 'lng' ? Number(value).toFixed(5) : value}`
      }).join(' ')))
      const roundTrip = async (what: string) => {
        const drawn = await table()
        await page.getByRole('button', { name: 'Write', exact: true }).click()
        await expect(page.getByText(new RegExp(`^The ${what} (was|were) written$`))).toBeVisible({ timeout: 60_000 })
        await page.getByRole('button', { name: 'Clear All' }).click()
        await expect(rows).toHaveCount(0)
        await page.getByRole('button', { name: 'Read', exact: true }).click()
        await expect(rows).toHaveCount(drawn.length, { timeout: 60_000 })
        expect(await table()).toEqual(drawn)
      }
      for (const [x, y] of [[-200, -60], [60, -130], [200, 30]] as const) await click(x, y)
      await expect(rows).toHaveCount(3)
      await roundTrip('mission')
      await shot(page, `plan-sitl-${vehicle}`)

      await page.getByRole('radio', { name: /^Fence/ }).click()
      await page.getByRole('button', { name: 'OK' }).click()
      await page.getByRole('button', { name: 'Polygon', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Draw a Polygon' }).click()
      for (const [x, y] of [[-260, -140], [260, -140], [260, 60], [-260, 60]] as const) await click(x, y)
      await click(-260, -140)
      const card = page.getByRole('region', { name: 'Polygon' })
      await card.getByRole('button', { name: 'Fence Inclusion' }).click()
      await card.getByRole('button', { name: 'Done' }).click()
      await roundTrip('fence')

      await page.getByRole('radio', { name: /^Rally/ }).click()
      await click(-40, 20)
      await roundTrip('rally points')
      await page.getByRole('radio', { name: /^Mission/ }).click()
      await expect(rows).toHaveCount(3)
    })
  })
