/** CONFIG's Onboard OSD with a made-up plane: TP ConfigOSD.cs, Controls/Osd/OsdScreens.cs and OsdScreenView.cs. Against ArduPilot: config-pages.sitl.spec.ts. */
import { expect, go, shot, test } from './app.ts'

// the plane has an OSD: its settings, a first screen in use and a second that is not
test.use({ query: 'fake=3' })
test('the OSD\'s settings and its screens are tabs; a screen has its settings in a line, its preview, and a list that is searched and typed in', async ({ started: { page } }) => {
  await go(page, 'CONFIG')
  await page.getByRole('navigation', { name: 'Config pages' }).getByRole('button', { name: 'Onboard OSD', exact: true }).click()
  // TP's bar, from the left
  const bar = page.getByRole('button', { name: 'Refresh', exact: true }).locator('..')
  await expect(bar.getByRole('button')).toHaveText(['Refresh', 'Write', 'Discard Changes'])
  await expect(page.getByRole('button', { name: 'Write', exact: true })).toBeDisabled()
  await expect(page.getByRole('tab')).toHaveText(['Settings', 'Screen 1', 'Screen 2'])

  // the OSD's own settings, one table
  const all = page.getByRole('group', { name: 'OSD settings' })
  await expect(all.getByText('Function', { exact: true })).toBeVisible()
  await expect(all.getByText('Screen switch transmitter channel')).toBeVisible()
  await expect(page.getByRole('application')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Screen 1' }).click()
  const view = page.getByRole('application', { name: 'The screen\'s layout' }), items = page.getByRole('listbox', { name: 'Screen 1 items' })
  await expect(view).toBeVisible()
  await expect(page.getByRole('group', { name: 'Screen 1 settings' }).getByRole('checkbox', { name: 'Use this screen' })).toBeChecked()
  // by their names, with what each shows after it
  await expect(items.getByRole('option').first()).toContainText('ALTITUDE')
  await expect(items.getByRole('option').first()).toContainText('Altitude')
  const count = await items.getByRole('option').count()
  // the preview as large as its side has room for, in whole characters, with its line under it
  const sizes = async () => [(await page.locator('.osd-stage').boundingBox())!, (await view.boundingBox())!] as const
  // once its side has its size
  await expect.poll(async () => {
    const [stage, picture] = await sizes()
    return picture.width % 30 === 0 && picture.width <= stage.width && picture.width > stage.width - 30
  }).toBe(true)
  const [, picture] = await sizes()
  const hint = (await page.getByText(/^Drag and drop elements/).boundingBox())!
  expect(hint.y - (picture.y + picture.height)).toBeLessThan(16)
  await shot(page, 'osd-screen')

  // an item's place is typed, with anything between its column and row
  const place = items.getByRole('textbox', { name: 'Place of ALTITUDE' })
  await expect(place).toHaveValue('23, 8')
  await place.fill('20 9')
  await place.press('Enter')
  await expect(place).toHaveValue('20, 9')
  await expect(page.getByRole('button', { name: /^Write/ }).first()).toHaveText(/Write\s*2/)
  // its tick shows and hides it
  await items.getByRole('checkbox', { name: 'Show WIND' }).click()
  await expect(items.getByRole('checkbox', { name: 'Show WIND' })).toBeChecked()
  // the arrow keys move the picked one, once the preview has the focus
  await items.getByRole('option').filter({ hasText: 'ALTITUDE' }).locator('.osd-what').click()
  await expect(items.getByRole('option').filter({ hasText: 'ALTITUDE' })).toHaveAttribute('aria-selected', 'true')
  await view.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(place).toHaveValue('19, 9')

  // searched by name and by what it shows
  const search = page.getByRole('textbox', { name: 'Search items' })
  await search.fill('batt')
  await expect.poll(() => items.getByRole('option').count()).toBe(3)
  await search.fill('nothing like this')
  await expect(items).toContainText('Nothing found')
  await search.fill('')
  await expect.poll(() => items.getByRole('option').count()).toBe(count)

  // one screen's layout on another, and all of it hidden
  await expect(page.getByRole('button', { name: 'Paste Layout' })).toBeDisabled()
  await page.getByRole('button', { name: 'Copy Layout' }).click()
  await page.getByRole('button', { name: 'Hide All Items' }).click()
  await expect(items.getByRole('checkbox', { checked: true })).toHaveCount(0)

  // a screen that isn't in use has its settings alone, and says how it gets its items
  await page.getByRole('tab', { name: 'Screen 2' }).click()
  await expect(page.getByText('Its items are here once it is in use. Tick Use this screen, then press Write and Refresh.')).toBeVisible()
  await expect(page.getByRole('application')).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Screen 2 settings' }).getByRole('checkbox', { name: 'Use this screen' })).not.toBeChecked()
  await shot(page, 'osd-unused')

  // Discard Changes puts back what the vehicle has
  await page.getByRole('button', { name: 'Discard Changes' }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await page.getByRole('tab', { name: 'Screen 1' }).click()
  await expect(items.getByRole('textbox', { name: 'Place of ALTITUDE' })).toHaveValue('23, 8')
})
