import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkText, defaultChecklist, formatChecklist, isTicked, newCheck, PARAM, parseChecklist, type Check, type Values } from '../../src/preflight/checklist.ts'
import { displayUnits } from '../../src/util/units.ts'

const file = readFileSync(new URL('./checklistDefault.xml', import.meta.url), 'utf8')
const values = (state: Record<string, unknown>, params: Record<string, number> = {}, units = displayUnits()): Values => ({ read: (n) => state[n], param: (n) => params[n], units })
const make = (c: Partial<Check>): Check => ({ ...newCheck(), ...c })

describe('checklist.xml', () => {
  it('reads TP’s default list, which ours is but for a misspelled name and a unit', () => {
    const list = parseChecklist(file)
    expect(list).toHaveLength(12)
    expect(list.map((c) => (c.description === 'Veryify GPS' ? { ...c, description: 'Verify GPS' } : c.name === 'alt' ? { ...c, text: '{value} < {trigger}' } : c))).toEqual(defaultChecklist)
  })
  it('writes the same file', () => {
    expect(formatChecklist(parseChecklist(file)).replaceAll('\r\n', '\n').trim()).toBe(file.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').trim())
  })
  it('keeps a further condition', () => {
    const list = [make({ description: 'A & B', condition: 'GT', and: make({ name: 'satcount', condition: 'GTEQ', limit: 6.5 }) })]
    expect(parseChecklist(formatChecklist(list))).toEqual(list)
  })
  it('refuses another file', () => expect(() => parseChecklist('<ArrayOfCustomWarning />')).toThrow())
})
describe('a check', () => {
  it('is ticked by its reading, in the units shown', () => {
    const c = make({ name: 'alt', condition: 'LT', limit: 5, text: '{value} < {trigger} {name}' })
    expect(isTicked(c, values({ alt: 2 }))).toBe(true)
    const feet = values({ alt: 2 }, {}, displayUnits({ altunits: 'Feet' }))
    expect(isTicked(c, feet)).toBe(false)
    expect(checkText(c, feet)).toBe('6.56 < 5 alt')
  })
  it('needs every condition', () => {
    const c = make({ condition: 'GTEQ', limit: 3, and: make({ name: 'satcount', condition: 'GTEQ', limit: 6 }) })
    expect(isTicked(c, values({ gpsstatus: 3, satcount: 5 }))).toBe(false)
    expect(isTicked(c, values({ gpsstatus: 3, satcount: 6 }))).toBe(true)
  })
  it('reads the parameter its name has in braces', () => {
    const c = make({ name: PARAM, description: 'Battery {BATT_CAPACITY}', condition: 'GT', limit: 4000, text: '{value} mAh {name}' })
    const v = values({}, { BATT_CAPACITY: 5200 })
    expect(isTicked(c, v)).toBe(true)
    expect(checkText(c, v)).toBe('5200 mAh {name}')
    expect(isTicked(c, values({}))).toBe(false)
    expect(checkText(c, values({}))).toBe('')
    // a further condition has no name of its own
    expect(isTicked(make({ ...c, name: 'satcount', condition: 'GT', limit: 5, and: make({ name: PARAM, condition: 'LT', limit: 6000 }) }), values({ satcount: 9 }, { BATT_CAPACITY: 5200 }))).toBe(true)
  })
  it('shows text and flags as they are, and nothing of what is not there', () => {
    expect(checkText(make({ name: 'mode', text: '{value}' }), values({ mode: 'Auto $&' }))).toBe('Auto $&')
    expect(checkText(make({ name: 'armed', text: '{value}' }), values({ armed: true }))).toBe('True')
    expect(checkText(make({ name: 'gone', text: '{value}' }), values({ gone: 1 }))).toBe('')
    expect(isTicked(make({ name: 'mode', condition: 'NEQ', limit: 4 }), values({ mode: 'Auto' }))).toBe(false)
  })
  it('by hand is never ticked by its reading', () => expect(isTicked(make({}), values({ gpsstatus: 6 }))).toBe(false))
})
