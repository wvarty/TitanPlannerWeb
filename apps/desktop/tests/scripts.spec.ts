import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from './app.ts'

// the real link host and the built Python, with nothing connected
test.use({ query: '' })
test('Scripts: select, run, abort, edit', async ({ started }) => {
  const { app, page } = started
  const file = join(mkdtempSync(join(tmpdir(), 'tgcs scripts ')), 'survey then orbit.py')
  writeFileSync(file, 'import time\nprint("Start Script", cs.mode == "")\nwhile True:\n    time.sleep(0.1)\n')
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
  await page.getByRole('tab', { name: 'Scripts' }).click()
  const run = page.getByRole('button', { name: 'Run Script' }), abort = page.getByRole('button', { name: 'Abort Script' })
  const out = page.getByRole('log', { name: 'Output' }), status = page.getByRole('status', { name: 'Script Status' })
  await expect(run).toBeDisabled()
  await expect(abort).toBeDisabled()
  await page.getByRole('button', { name: 'Select Script' }).click()
  await expect(page.getByLabel('Selected Script')).toHaveValue(file)
  await run.click()
  await expect(out).toContainText('Start Script True', { timeout: 20_000 })
  await expect(status).toHaveText(/Running, 00:0\d/)
  await expect(run).toBeDisabled()
  await page.screenshot({ path: test.info().outputPath('scripts.png') })
  await abort.click()
  await expect(status).toContainText('Aborted')

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const text = page.getByRole('textbox', { name: 'Script', exact: true })
  await text.fill('print("edited")\nnope()\n')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  await page.getByRole('button', { name: 'Close' }).last().click()
  expect(readFileSync(file, 'utf8')).toBe('print("edited")\nnope()\n')
  await run.click()
  await expect(out).toContainText("NameError: name 'nope' is not defined", { timeout: 20_000 })
  await expect(status).toContainText('Stopped by an error')
  await page.screenshot({ path: test.info().outputPath('scripts-error.png') })
})
