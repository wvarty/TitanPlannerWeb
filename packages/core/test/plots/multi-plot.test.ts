import { describe, expect, it } from 'vitest'
import { formatLive, formatPlot, formatPlots, isPlottable, parseLive, parsePlot, parsePlots, plotCells, plotColumns, plotId, plottable, plotUnits, plotValue, unitsOf } from '../../src/plots/multi-plot.ts'
import { displayUnits } from '../../src/util/units.ts'

const size = (width: number, height: number) => ({ width, height })
const cell = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

describe('MultiPlotTests', () => {
  it('OneGraphIsOneColumn', () => expect(plotColumns(1, size(500, 300))).toBe(1))
  it('NoGraphsHaveNoColumns', () => expect(plotColumns(0, size(500, 300))).toBe(0))
  it('NoSpaceIsOneColumn', () => expect(plotColumns(3, size(0, 0))).toBe(1))
  it('FourGraphsAtFiveByThreeAreTwoByTwo', () => expect(plotColumns(4, size(1000, 600))).toBe(2))
  it('AWideAreaPutsGraphsSideBySide', () => expect(plotColumns(3, size(1500, 300))).toBe(3))
  it('ATallAreaStacksGraphs', () => expect(plotColumns(3, size(500, 900))).toBe(1))
  it('SixGraphsInATallerAreaAreTwoColumnsOfThree', () => expect(plotColumns(6, size(1000, 900))).toBe(2))
  it('AnEvenCountIsSplitEvenly', () => {
    expect(plotColumns(6, size(2000, 600))).toBe(3)
    expect(6 % plotColumns(6, size(1700, 900))).toBe(0)
    expect(8 % plotColumns(8, size(1600, 700))).toBe(0)
  })
  it('AnOddCountCanHaveAShortLastRow', () => expect(plotColumns(5, size(1500, 600))).toBe(3))
  it('TheRowsAreAsEvenAsTheyCanBe', () => {
    // 15 in a wide strip: 7 columns are nearest 2:1, but leave one across the last row
    const area = size(1940, 440)
    expect(plotColumns(15, area, 10, 2)).toBe(5)
    for (let count = 1; count <= 40; count++) {
      const columns = plotColumns(count, area, 10, 2)
      expect(Math.ceil(count / Math.ceil(count / columns)), `${count} in ${columns} columns`).toBe(columns)
    }
  })
  it('TheGapsCountAgainstTheSpace', () => expect(plotColumns(4, size(1000, 600), 100)).toBe(2))
  it('CellsAreRowsWithGapsBetween', () => {
    expect(plotCells(4, cell(0, 0, 1000, 600), 2, 10)).toEqual([cell(0, 0, 495, 295), cell(505, 0, 1000, 295), cell(0, 305, 495, 600), cell(505, 305, 1000, 600)])
  })
  it('TheLastRowSharesItsWidth', () => {
    expect(plotCells(3, cell(0, 0, 900, 600), 2)).toEqual([cell(0, 0, 450, 300), cell(450, 0, 900, 300), cell(0, 300, 900, 600)])
  })
  it('CellsTileTheAreaToThePixel', () => {
    const area = cell(10, 20, 1013, 721), cells = plotCells(7, area, 3, 7)
    for (const row of [[0, 1, 2], [3, 4, 5], [6]]) {
      expect(cells[row[0]!]!.left).toBe(area.left)
      expect(cells[row.at(-1)!]!.right).toBe(area.right)
      for (let i = 1; i < row.length; i++) expect(cells[row[i]!]!.left - cells[row[i - 1]!]!.right).toBe(7)
    }
    expect(cells[0]!.top).toBe(area.top)
    expect(cells[3]!.top - cells[0]!.bottom).toBe(7)
    expect(cells[6]!.bottom).toBe(area.bottom)
  })
  it('AStatusGraphIsRemembered', () => {
    const graph = parsePlot('status:alt')!
    expect(graph).toEqual({ status: 'alt', derivative: false })
    expect(formatPlot(graph)).toBe('status:alt')
  })
  it('AFieldGraphIsRememberedWithItsDerivative', () => {
    const graph = parsePlot('mavlink:1:1:30:roll;d')!
    expect(graph).toEqual({ sysid: 1, compid: 1, msgid: 30, field: 'roll', derivative: true })
    expect(formatPlot(graph)).toBe('mavlink:1:1:30:roll;d')
    expect(plotId(graph)).toBe('mavlink:1:1:30:roll')
  })
  it('WhatIsNotAGraphIsLeftOut', () => {
    for (const text of ['status:', 'mavlink:1:x:30:roll', 'mavlink:1:300:30:roll', 'mavlink:1:1:30', 'something else', null]) expect(parsePlot(text), String(text)).toBeUndefined()
  })
  it('TheListKeepsItsOrderAndDropsWhatCantBeRead', () => {
    const graphs = parsePlots('status:alt|nonsense|mavlink:1:1:30:roll;d||status:roll')
    expect(graphs.map(formatPlot)).toEqual(['status:alt', 'mavlink:1:1:30:roll;d', 'status:roll'])
    expect(formatPlots(graphs)).toBe('status:alt|mavlink:1:1:30:roll;d|status:roll')
  })
  it('UnitsAreTheBracketsAtTheEnd', () => {
    expect(unitsOf('Altitude (m)')).toBe('m')
    expect(unitsOf('Roll (°)')).toBe('°')
    expect(unitsOf('Mode')).toBe('')
    expect(unitsOf(null)).toBe('')
  })
  it('NumbersAndYesNoCanBeGraphedButTextCant', () => {
    expect(plottable()).toEqual(expect.arrayContaining(['alt', 'roll', 'armed']))
    expect(plottable()).not.toContain('mode')
    expect(isPlottable('mode')).toBe(false)
    expect(isPlottable('no such value')).toBe(false)
  })
  it('NothingIsReadWithoutAVehicle', () => expect(plotValue('alt', undefined, displayUnits())).toBeNaN())
})

it('reads a value in the units shown, and yes as 1', () => {
  const feet = displayUnits({ altunits: 'Feet' })
  expect(plotValue('alt', 100, feet)).toBeCloseTo(328.08, 2)
  expect(plotUnits('alt', feet)).toBe('ft')
  expect(plotValue('armed', true, feet)).toBe(1)
  expect(plotUnits('customfield0', feet, new Map([['customfield0', 'MAV_TEMP']]))).toBe('')
})
it('keeps the values of Live Data as TP does, a custom field with its name', () => {
  const { names, custom } = parseLive('roll|customfield0MAV_WINDSPD|customfield12|roll|alt|')
  expect(names).toEqual(['roll', 'customfield0', 'customfield12', 'alt'])
  expect([...custom]).toEqual([['customfield0', 'MAV_WINDSPD']])
  expect(formatLive(names, custom)).toBe('roll|customfield0MAV_WINDSPD|customfield12|alt|')
  expect(parseLive(Array.from({ length: 25 }, (_, i) => `f${i}`).join('|')).names).toHaveLength(20)
})
