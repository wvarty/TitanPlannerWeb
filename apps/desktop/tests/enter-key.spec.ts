import { expect, test, SMOKE } from './app.ts'

test.use({ query: 'fake=1' })
test('Enter in a question answers it once, and does not press the button behind it again', SMOKE, async ({ started: { page } }) => {
  await page.getByRole('tab', { name: 'Actions', exact: true }).click()
  const button = page.getByRole('button', { name: 'Message', exact: true })
  await button.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('One')
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await page.waitForTimeout(400)
  await expect(dialog).toHaveCount(0)

  // the mode picker's list
  const mode = page.getByRole('button', { name: /^Flight mode:/ })
  await mode.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('combobox', { name: 'Search modes' }).fill('Loiter')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  await expect(page.getByRole('combobox', { name: 'Search modes' })).toHaveCount(0)
})
