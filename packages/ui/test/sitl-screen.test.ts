import { describe, expect, it } from 'vitest'
import { outputOf, vehiclesIn } from '../src/sitl/output.ts'
import { addPlace, checkHeading, checkName, firstPlace, parsePlaces } from '../src/sitl/locations.ts'

const field = { Name: 'Field', Lat: -27.5, Lng: 153.1, Heading: 90 }
describe('simulator locations: TP SITL.cs', () => {
  it('reads what TP keeps, and nothing from what is not a list of places', () => {
    expect(parsePlaces('[{"Name":"Field","Lat":-27.5,"Lng":153.1,"Heading":90},{"Name":"No heading","Lat":1,"Lng":2},{"Name":"Bad"},null,{"Name":"apollo xi field","Lat":1,"Lng":2}]'))
      .toEqual([field, { Name: 'No heading', Lat: 1, Lng: 2, Heading: 0 }])
    for (const bad of ['', '{', '{}', 'null', '3']) expect(parsePlaces(bad)).toEqual([])
  })
  it('a place of the same name, whatever its case, is replaced', () => {
    const list = addPlace([field, { ...field, Name: 'Other' }], { ...field, Name: 'FIELD', Lat: 1 })
    expect(list.map((p) => [p.Name, p.Lat])).toEqual([['Other', -27.5], ['FIELD', 1]])
  })
  it('names and headings', () => {
    expect(checkName('  ')).toMatch(/empty/)
    expect(checkName(firstPlace.Name.toUpperCase())).toMatch(/overwrite/)
    expect(checkName('Field')).toBeUndefined()
    expect(['0', '360', ' 12.5 '].map(checkHeading)).toEqual([undefined, undefined, undefined])
    for (const bad of ['', '361', '-1', 'x']) expect(checkHeading(bad)).toBeDefined()
  })
})

describe("a swarm's output", () => {
  const lines = ['10: b', '1: a', '10: 1: c', 'no number']
  it('by vehicle, without its number', () => {
    expect(vehiclesIn(lines)).toEqual([1, 10])
    expect(outputOf(lines, 1)).toEqual(['a'])
    expect(outputOf(lines, 10)).toEqual(['b', '1: c'])
    expect(outputOf(lines, 0)).toBe(lines)
  })
})
