import { describe, expect, test } from 'vitest'
import { mergePois, poiInk, poiName, writePois } from '../../src/poi/poi.ts'

describe('POI file', () => {
  const file = '-35.3632\t149.1652\tField\r\n-35.4\t149.2\tTower\t#FF8000\r\n'
  test('a file reads and writes as it was', () => {
    const { pois } = mergePois([], file)
    expect(pois).toEqual([{ lat: -35.3632, lng: 149.1652, name: 'Field' }, { lat: -35.4, lng: 149.2, name: 'Tower', color: '#FF8000' }])
    expect(writePois(pois)).toBe(file)
  })
  test('P-UP-16: loading twice, or a file with duplicates, adds nothing twice', () => {
    const once = mergePois([], file + file)
    expect([once.added, once.skipped]).toEqual([2, 2])
    expect(mergePois(once.pois, file)).toMatchObject({ added: 0, skipped: 2 })
  })
  test('the same place under another name is another point', () => {
    expect(mergePois(mergePois([], file).pois, '-35.4\t149.2\tMast').added).toBe(1)
  })
  test('lines that are none are left out', () => {
    expect(mergePois([], 'lat\tlng\tname\n1\t2\n\n91\t0\tPole\n1,5\t2\tComma\n\uFEFF').pois).toEqual([])
  })
  test('a name keeps to its line', () => expect([poiName(' a\tb\r\nc '), poiName('\t\n')]).toEqual(['a b c', 'POI']))
  test('its outline and dot are dark on a light disc, and white on any other: TP GMapMarkerPOI.Draw', () => {
    expect(['#FF911B', '#12AB34', '#000000', undefined, 'var(--cy)'].map(poiInk)).toEqual(['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF'])
    expect(['#FFFFFF', '#FFFF66', '#e0e0e0'].map(poiInk)).toEqual(['#282C32', '#282C32', '#282C32'])
    // 200 is not over it
    expect(poiInk('#C8C8C8')).toBe('#FFFFFF')
  })
})
