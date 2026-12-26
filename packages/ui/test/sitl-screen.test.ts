import { describe, expect, it } from 'vitest'
import { added, blocks, mostLines } from '../src/sitl/output.ts'
import { addPlace, allPlaces, checkHeading, checkName, firstPlace, givenPlaces, parsePlaces } from '../src/sitl/locations.ts'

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
  it('ArduPilot’s places follow the person’s own, by name, and give way to one of the same name', () => {
    // Tools/autotest/locations.txt, but for Apollo XI, which is the first here
    expect(givenPlaces).toHaveLength(124)
    expect(givenPlaces.find((p) => p.Name === 'CMAC')).toEqual({ Name: 'CMAC', Lat: -35.363261, Lng: 149.16523, Heading: 353 })
    expect(givenPlaces.some((p) => /^apollo xi/i.test(p.Name))).toBe(false)
    const names = givenPlaces.map((p) => p.Name.toLowerCase())
    expect(names).toEqual([...names].sort())
    expect(new Set(names).size).toBe(names.length)
    for (const p of givenPlaces) expect(Math.abs(p.Lat) <= 90 && Math.abs(p.Lng) <= 180 && p.Heading >= 0 && p.Heading <= 360, p.Name).toBe(true)
    const all = allPlaces([field, { ...field, Name: 'cmac' }])
    expect(all.slice(0, 3).map((p) => p.Name)).toEqual([firstPlace.Name, 'Field', 'cmac'])
    expect(all).toHaveLength(1 + 2 + 123)
    expect(all.filter((p) => p.Name.toLowerCase() === 'cmac')).toHaveLength(1)
  })
  it('names and headings', () => {
    expect(checkName('  ')).toMatch(/empty/)
    expect(checkName(firstPlace.Name.toUpperCase())).toMatch(/overwrite/)
    expect(checkName('Field')).toBeUndefined()
    expect(['0', '360', ' 12.5 '].map(checkHeading)).toEqual([undefined, undefined, undefined])
    for (const bad of ['', '361', '-1', 'x']) expect(checkHeading(bad)).toBeDefined()
  })
})

describe('what the simulators print: TP SITL.Layout.cs', () => {
  it('joins what came since, by vehicle in the order of their numbers', () => {
    const one = added([], [{ vehicle: 10, lines: ['b'] }, { vehicle: 2, lines: ['a'] }])
    expect(added(one, [{ vehicle: 10, lines: ['c', ''] }, { vehicle: 1, lines: ['z'] }])).toEqual([{ vehicle: 1, first: 0, lines: ['z'] }, { vehicle: 2, first: 0, lines: ['a'] }, { vehicle: 10, first: 0, lines: ['b', 'c', ''] }])
  })
  it('keeps the last 3000 lines of each, and how many are gone', () => {
    const line = (i: number) => String(i), [p] = added(added([], [{ vehicle: 0, lines: Array.from({ length: mostLines }, (_, i) => line(i)) }]), [{ vehicle: 0, lines: ['3000', '3001'] }])
    expect([p!.first, p!.lines.length, p!.lines[0], p!.lines.at(-1)]).toEqual([2, 3000, '2', '3001'])
  })
  it('is drawn in blocks that stay where they are as lines come and go', () => {
    const from = (first: number, n: number) => blocks({ vehicle: 0, first, lines: Array.from({ length: n }, (_, i) => String(first + i)) }, 10).map((b) => [b.at, b.from, b.lines.length, b.lines[0]])
    expect(from(0, 25)).toEqual([[0, 0, 10, '0'], [10, 10, 10, '10'], [20, 20, 5, '20']])
    expect(from(13, 12)).toEqual([[10, 13, 7, '13'], [20, 20, 5, '20']])
    expect(from(0, 0)).toEqual([])
  })
})
