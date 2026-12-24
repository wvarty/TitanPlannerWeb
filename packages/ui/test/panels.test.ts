/** Auto hide left panel when connected, over the theme's own rules. */
import { expect, test } from 'vitest'
import { navRules, themeHides } from '../src/theme/panels.ts'

const stays = { mode: 'push', reveal: 'always' } as const, hides = { mode: 'overlay', reveal: 'hover' } as const
const titan = { ...stays, when: { connected: hides } }
const now = (connected: boolean) => ({ connected, armed: false, narrow: false })

test('nothing chosen is the theme’s', () => {
  expect([themeHides(stays), themeHides(titan), themeHides({ reveal: 'hover' }), themeHides(undefined)]).toEqual([false, true, true, false])
  expect([navRules(stays, undefined, now(true)), navRules(titan, undefined, now(false)), navRules(titan, undefined, now(true))]).toEqual([stays, stays, hides])
})
test('on hides it while a vehicle is connected, or as the theme does; off never does', () => {
  expect([navRules(stays, true, now(false)), navRules(stays, true, now(true)), navRules(titan, true, now(true))]).toEqual([stays, hides, hides])
  expect(navRules({ mode: 'push', reveal: 'hover' }, true, now(false))).toEqual({ mode: 'push', reveal: 'hover' })
  expect(navRules(titan, false, now(true))).toEqual(stays)
})
