/** The app is TitanGCS, in one word. Its former name doesn't come back, as with a branch from before: tools/rename/rename.ts gives that the new one. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '../../..')
const former = /titan ?-?planner ?-?web|@tpn\/|\bTPN_[A-Z]|\btpn|titan[ -]gcs/i
/** where the repository is until it has moved */
const told = /wvarty\/TitanPlannerWeb|\bcd TitanPlannerWeb/g
/** others' data, in which the letters mean something else */
const others = [':!tools/rename', ':!apps/desktop/test/name.test.ts', ':!testdata', ':!packages/outputs/src/data', ':!packages/core/data', ':!packages/core/src/logs/generated']

it.skipIf(!existsSync(join(root, '.git')))('the former name is nowhere', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean)
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.', ...others)
  expect(files.length).toBeGreaterThan(1000)
  const found = files.filter((f) => existsSync(join(root, f))).flatMap((f) => {
    const bytes = readFileSync(join(root, f))
    const text = bytes.includes(0) ? '' : bytes.toString('utf8')
    return [...(former.test(f) ? [f] : []), ...(former.test(text) ? text.split('\n').flatMap((line, i) => {
      const rest = line.includes('until 0.4.0') ? '' : line.replace(told, '')
      return former.test(rest) ? [`${f}:${i + 1} ${rest.trim().slice(0, 120)}`] : []
    }) : [])]
  })
  expect(found).toEqual([])
})
