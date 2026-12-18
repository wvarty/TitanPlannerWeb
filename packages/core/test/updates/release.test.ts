import { describe, expect, it } from 'vitest'
import { compareVersions, isVersion, packageFor, parseChangeLog, parseChecksums } from '../../src/updates/release.ts'

const changeLog = `Development Build 1.3.9815.1

Changes since TitanPlanner 1.3.9800.1.

TitanPlanner
* First change (1111111)
* Second change (2222222)
* Third change (3333333)
* Fourth change (4444444)
* Fifth change (5555555)
* Sixth change (6666666)

Upstream Mission Planner (2 commits)
* Upstream one (aaaaaaa)
* Upstream two (bbbbbbb)

Full diff: https://github.com/Titan-Dynamics/TitanPlanner/compare/abc...def
`
describe('UpdateNoticeTests (TP MissionPlannerTests/Controls)', () => {
  it('TheForksNewestComeFirstWithoutTheirCommits', () =>
    expect(parseChangeLog(changeLog, 5)).toEqual(['Sixth change', 'Fifth change', 'Fourth change', 'Third change', 'Second change']))
  it('UpstreamsOnlyWhenTheForkHasNone', () =>
    expect(parseChangeLog('Changes since TitanPlanner 1.3.9800.1.\n\nUpstream Mission Planner (2 commits)\n* Upstream one (aaaaaaa)\n* Upstream two (bbbbbbb)\n', 5)).toEqual(['Upstream two', 'Upstream one']))
  it('TheCapIsNotAChange', () =>
    expect(parseChangeLog('TitanPlanner\r\n* One (1111111)\r\n* Two (2222222)\r\n* ...and 12 more, see the full diff\r\n', 5)).toEqual(['Two', 'One']))
  it('NoChangesIsAnEmptyList', () => {
    expect(parseChangeLog('No new commits since TitanPlanner 1.3.9800.1.\n', 5)).toEqual([])
    expect(parseChangeLog(null, 5)).toEqual([])
  })
})
describe('a release', () => {
  it('compares versions by their numbers', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1)
    expect(compareVersions('1.2', '1.2.0.0')).toBe(0)
    expect(compareVersions('1.2.0-beta', '1.2.0')).toBe(-1)
    expect(() => compareVersions('1.2', '<html>')).toThrow('Not a version')
    expect(isVersion('<!DOCTYPE html>')).toBe(false)
  })
  it('TheChecksumsGiveEachFileFromTheInstallFolder, and the one for this computer', () => {
    const h = 'A'.repeat(64)
    const sums = parseChecksums(`${h}  Titan-Planner-Next-0.2.0-mac-arm64.zip\r\n${h} *Titan-Planner-Next-0.2.0-win-x64-setup.exe\n${h}  dist/Titan-Planner-Next-0.2.0-win-x64.zip\n${h}  Titan-Planner-Next-0.2.0-linux-x86_64.AppImage\nnot a line\n`)
    expect(sums.size).toBe(4)
    expect(sums.get('Titan-Planner-Next-0.2.0-win-x64.zip')).toBe(h.toLowerCase())
    expect(packageFor(sums.keys(), 'win32', 'x64')).toMatch(/setup\.exe$/)
    expect(packageFor(sums.keys(), 'darwin', 'arm64')).toMatch(/mac-arm64\.zip$/)
    expect(packageFor(sums.keys(), 'darwin', 'x64')).toBeUndefined()
    expect(packageFor(sums.keys(), 'linux', 'x64')).toMatch(/AppImage$/)
  })
})
