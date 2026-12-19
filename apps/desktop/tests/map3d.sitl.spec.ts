import { shot } from './app.ts'
import { arm, chooseMode, connect, expect, test } from './sitl.ts'

test.use({ settings: { map3d_stats_for_nerds: 'True', map3d_show_trail: 'True' } })
test.setTimeout(240_000)

test('the 3D map takes up the vehicle once it has a position, lets go of it on disconnect, and shows its log', async ({ page, sitl }) => {
  await connect(page, sitl)
  const pane = page.getByRole('group', { name: '3D Map', exact: true })
  if (!(await pane.isVisible())) await page.getByRole('tab', { name: '3D Map', exact: true }).click()
  const camera = pane.locator('dt:text-is("Camera") + dd')
  await expect(camera).toHaveText('Chase, vehicle connected', { timeout: 90_000 })
  await chooseMode(page, 'Guided')
  await arm(page)
  await page.waitForTimeout(1500)
  await shot(page, 'map3d-sitl')
  await page.getByRole('button', { name: /^Connection: / }).click()
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(camera).toHaveText('Free look, following 2D map', { timeout: 20_000 })

  // and its telemetry log plays in it
  const logs = page.getByRole('tab', { name: 'Logs', exact: true })
  if (await logs.isVisible()) await logs.click()
  else {
    await page.getByRole('button', { name: 'More tabs' }).click()
    await page.getByRole('menuitem', { name: 'Logs', exact: true }).click()
  }
  await page.getByRole('radio', { name: 'Telemetry Logs' }).click()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await page.getByRole('treeitem', { level: 2 }).first().dblclick()
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(camera).toHaveText('Chase, vehicle connected', { timeout: 60_000 })
  await shot(page, 'map3d-playback')
})
