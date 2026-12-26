import type { MapProvider, OfflineArea } from '@tgcs/core/api/services.ts'
import { describe, expect, it } from 'vitest'
import { areaName, coverage, defaultMaxZoom, formatSize, importText, packName, packText, percent, sizeKm, sizeText } from '../src/windows/maps/text.ts'

const area = { west: 149.1, east: 149.2, south: -35.4, north: -35.3 }
const entry = (name: string, provider = 'OpenStreetMap'): OfflineArea => ({ id: name, name, provider, area, minZoom: 1, maxZoom: 12, created: 0, source: '' })
const provider: MapProvider = { id: 'OpenStreetMap', name: 'OpenStreetMap', attribution: '', maxZoom: 19 }

describe('offline map texts, as TP', () => {
  it('writes sizes', () => {
    expect([999, 2048, 5 * 2 ** 20, 1.5 * 2 ** 30].map(formatSize)).toEqual(['999 B', '2 KB', '5.0 MB', '1.50 GB'])
    expect(sizeKm(area).height).toBeCloseTo(11.12, 2)
    expect(sizeText(area)).toBe('9.1 by 11.1 km')
    expect(areaName(area)).toBe('Area -35.3500, 149.1500')
  })
  it('says 100% only when every tile is there', () => {
    expect(percent(coverage({ tiles: 994, expected: 1000 }))).toBe('99%')
    expect(percent(coverage({ tiles: 1000, expected: 1000 }))).toBe('100%')
    expect(percent(coverage({ tiles: 0, expected: 0 }))).toBe('0%')
  })
  it('names a pack after its areas', () => {
    expect(packName(['Field'])).toBe('Field.mappack')
    expect(packName(['A/B: c', 'x', 'y'])).toBe('A_B_ c +2 more.mappack')
    expect(packName([''])).toBe('offline-maps.mappack')
  })
  it('says what is in a pack', () => {
    const areas = Array.from({ length: 14 }, (_, i) => entry(`a${i}`))
    const text = packText({ tiles: 1234, providers: ['OpenStreetMap', 'Other'], areas, application: '', created: null }, [provider])
    expect(text).toMatch(/^1,234 tiles in file\n {4}a0 {2}\(OpenStreetMap, zoom 1–12\)/)
    expect(text).toContain('…and 2 more')
    expect(text).toContain('no map source named Other.')
    expect(packText({ tiles: 1, providers: ['OpenStreetMap'], areas: [], application: '', created: null }, [provider])).toMatch(/^1 tile in file\nMap sources: OpenStreetMap\n\nImport/)
    expect(importText({ added: 2, skipped: 1, ignored: 0, cancelled: false, areas: [entry('a')], unknownProviders: [] })).toBe('2 tiles copied, 1 was already present.\n1 area added to the list.')
    expect(importText({ added: 2, skipped: 0, ignored: 1, cancelled: true, areas: [], unknownProviders: [] })).toBe('Import cancelled. 2 tiles copied, 0 were already present.\n1 other file in the pack was left out.')
  })
  it('offers no more zooms at first than a sensible download has', () => {
    const zooms = Array.from({ length: 24 }, (_, i) => ({ zoom: i + 1, tiles: 4 ** Math.max(0, i - 8) }))
    expect(defaultMaxZoom(zooms)).toBe(15)
    expect(defaultMaxZoom(zooms.map((z) => ({ ...z, tiles: 1 })))).toBe(20)
    expect(defaultMaxZoom([])).toBe(0)
  })
})
