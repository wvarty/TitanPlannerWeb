import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const shown = vi.hoisted(() => [] as unknown[])
vi.mock('electron', () => ({
  app: { isReady: () => true, exit: vi.fn() },
  dialog: { showMessageBox: (o: unknown) => (shown.push(o), Promise.resolve({ response: 0 })), showErrorBox: vi.fn() },
}))
const { catchErrors, logError } = await import('../src/main/errors.ts')

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tgcs-errors-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('writes an uncaught error to the file and shows it', async () => {
  const file = join(dir, 'a', 'main-errors.log')
  const before = process.listeners('uncaughtException')
  catchErrors(file)
  const caught = process.listeners('uncaughtException').find((l) => !before.includes(l))!
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  caught(new Error('boom'), 'uncaughtException')
  caught(new Error('again'), 'uncaughtException')
  process.off('uncaughtException', caught)
  process.off('unhandledRejection', process.listeners('unhandledRejection').at(-1)!)
  expect(readFileSync(file, 'utf8')).toMatch(/boom[\s\S]*again/)
  expect(shown).toHaveLength(1)
  expect(shown[0]).toMatchObject({ detail: expect.stringContaining('boom') as string })
})
it('starts the file again when it is large', () => {
  const file = join(dir, 'main-errors.log')
  writeFileSync(file, 'x'.repeat(1024 * 1024 + 1))
  logError(file, 'what', new Error('new'))
  expect(readFileSync(file, 'utf8')).toMatch(/new/)
  expect(readFileSync(file, 'utf8').length).toBeLessThan(2000)
  expect(readFileSync(`${file}.old`, 'utf8')[0]).toBe('x')
})
