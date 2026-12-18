import { expect, test } from 'vitest'
import { arrangeTabs, joinTabs } from '../src/fly/tab-arrangement.ts'

// TP MissionPlannerTests/Utilities/TabArrangementTests.cs
const Tabs = ['tabQuick', 'tabActions', 'tabParams', 'tabMessages', 'tabSwarm', 'tabGauges', 'tabLiveData', 'tab3DMap', 'tabPlugin']
const arrange = (hud?: string, map?: string, removed?: string, tabs = Tabs) =>
  arrangeTabs(tabs, ['tabActions', 'tabQuick'], ['tab3DMap', 'tabMessages', 'tabParams', 'tabLiveData'], ['tabSwarm', 'tabGauges'], { hud, map, removed })

test('AtFirstEachSideHasItsDefaultsInTheirOrder', () => {
  expect(arrange()).toEqual({ hud: ['tabActions', 'tabQuick', 'tabPlugin'], map: ['tab3DMap', 'tabMessages', 'tabParams', 'tabLiveData'] })
})
test('AtFirstATabTheDefaultsDontNameIsAtTheEndOfTheHuds', () => {
  const { hud } = arrange()
  expect(hud.at(-1)).toBe('tabPlugin')
  expect(hud).not.toContain('tabSwarm')
  expect(hud).not.toContain('tabGauges')
})
test('TheKeptOrderIsKept', () => {
  expect(arrange('tabQuick;tabMessages;', 'tabLiveData;tabActions;', 'tabParams;tab3DMap;tabPlugin;'))
    .toEqual({ hud: ['tabQuick', 'tabMessages'], map: ['tabLiveData', 'tabActions'] })
})
test('ATabNoKeptListNamesGoesWhereItWouldByDefault', () => {
  expect(arrange('tabQuick;', 'tabParams;', 'tabMessages;')).toEqual({ hud: ['tabQuick', 'tabActions', 'tabPlugin'], map: ['tabParams', 'tabLiveData', 'tab3DMap'] })
})
test('ATabRemovedByDefaultStaysWhereTheUserPutIt', () => {
  expect(arrange('tabQuick;tabSwarm;', 'tab3DMap;tabGauges;', 'tabActions;tabParams;tabMessages;tabLiveData;tabPlugin;'))
    .toEqual({ hud: ['tabQuick', 'tabSwarm'], map: ['tab3DMap', 'tabGauges'] })
})
test('ATabOnBothSidesIsUnderTheMap', () => {
  expect(arrange('tabQuick;tabParams;tabActions;tabPlugin;', 'tabParams;tabLiveData;tab3DMap;tabMessages;', ''))
    .toEqual({ hud: ['tabQuick', 'tabActions', 'tabPlugin'], map: ['tabParams', 'tabLiveData', 'tab3DMap', 'tabMessages'] })
})
test('TabsThatCannotShowAreLeftOut', () => {
  expect(arrange('tabQuick;tabActions;', 'tabParams;tab3DMap;', '', ['tabQuick', 'tabParams'])).toEqual({ hud: ['tabQuick'], map: ['tabParams'] })
})
test('ASideLeftEmptyStaysEmpty', () => {
  const { hud, map } = arrange('', 'tabQuick;tabActions;tabParams;tabMessages;tabLiveData;tab3DMap;tabPlugin;', 'tabSwarm;tabGauges;')
  expect([hud.length, map.length]).toEqual([0, 7])
})
test('JoinEndsEveryNameWithASemicolon', () => {
  expect([joinTabs(['tabQuick', 'tabParams']), joinTabs([])]).toEqual(['tabQuick;tabParams;', ''])
})
