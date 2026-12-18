/** TP MotorFrameTests.cs and MotorFrameImagesTests.cs. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { classTiles, frameFile, frames, frameWarning, parseMotorFrame, typeName, typesOf, type MotorFrame } from '../../src/setup/motor-frame.ts'
import { assignMotor, motorFunction, motorOf, motorsOf, MotorTestRun, swapMotors, type MotorLayouts } from '../../src/setup/motors.ts'

const data = (f: string) => readFileSync(fileURLToPath(new URL(`../../data/${f}`, import.meta.url)), 'utf8')
const shipped = (c: number, t: number): MotorFrame => parseMotorFrame(data(`MotorFrames/${frameFile(c, t)}`))!
const places = (f: MotorFrame) => f.motors.map((m) => `${m.letter ?? ''}${m.number} ${m.place}`).join('; ')
const layouts = JSON.parse(data('APMotorLayout.json')) as MotorLayouts
const params = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, value]) => [k, { value }]))

describe('diagrams', () => {
  it('EveryFrameShipsADiagram, EveryDiagramIsRead', () => {
    expect(frames).toHaveLength(43)
    for (const { frameClass, frameType } of frames) {
      const f = shipped(frameClass, frameType)
      expect(f.arms.length).toBeGreaterThanOrEqual(2)
      // each motor is told apart by its place alone
      expect(new Set(f.motors.map((m) => m.place)).size, places(f)).toBe(f.motors.length)
    }
  })
  it('DiagramsAgreeWithTheMotorList', () => {
    expect(layouts.Version).toBe('AP_Motors library test ver 1.2')
    for (const l of layouts.layouts) {
      const f = shipped(l.Class, l.Type)
      expect(f.motors).toHaveLength(l.motors.length)
      for (const m of l.motors) {
        const read = f.motors.find((a) => a.letter === String.fromCharCode(64 + m.TestOrder))!
        expect([read.number, read.turns], `${l.Class}/${l.Type}`).toEqual([`${m.Number}`, m.Rotation === '?' ? undefined : m.Rotation])
      }
    }
  })
  it('PlacesAreInWords', () => {
    expect(places(shipped(1, 1))).toBe('A1 Front right; B4 Rear right; C2 Rear left; D3 Front left')
    expect(places(shipped(1, 0))).toBe('A3 Front; B1 Right; C4 Rear; D2 Left')
    // two in each quarter
    expect(places(shipped(3, 1))).toMatch(/^A1 Front right; B3 Right front; C8 Right rear; D4 Rear right/)
    // over one another
    expect(places(shipped(4, 1))).toMatch(/^A1 Front right, top; B6 Front right, bottom/)
  })
  it('ATricopterHasItsTailServo', () => {
    // a type that isn't a tricopter's own (X, as a new one has) is flown as the plain one
    const f = shipped(7, 1)
    expect(places(f)).toBe('A1 Front right; B4 Rear; C7 Tail servo; D2 Front left')
    expect(f.motors.find((m) => m.letter === 'C')!.servo).toBe(true)
    expect(f.motors.some((m) => m.level !== 0)).toBe(false)
  })
  it('SomethingElseIsNoFrame, UnknownFramesHaveNoDiagram', () => {
    for (const s of [undefined, '<html>not found', '<svg xmlns="http://www.w3.org/2000/svg"><g id="layer-motors" /></svg>', '<svg><g id="layer-motors"><use x="1" y="2" href="#CW" /></g></svg>'])
      expect(parseMotorFrame(s)).toBeUndefined()
    expect(frameFile(99, 99)).toBeUndefined()
  })
})
describe('the frame page', () => {
  it('has the types of a class in TP’s order, those the firmware lists', () => {
    expect(typesOf(1, [])).toEqual([1, 12, 18, 13, 14, 0, 3, 2, 4, 5, 19, 6, 17, 16])
    expect(typesOf(1, [0, 1, 3])).toEqual([1, 0, 3])
    expect(typesOf(5, [])).toEqual([1, 10, 11])
    expect(typesOf(10, [])).toEqual([])
    expect(typeName(1, 3)).toEqual({ name: 'H', about: 'Turns opposite to X' })
    expect(typeName(2, 3).about).toBe('Arms in an H')
    expect(typeName(5, 1).name).toBe('Y6A')
  })
  it('has tiles for the classes the firmware has, and says what is wrong', () => {
    expect(classTiles([1, 2, 10], true).map((t) => t.name)).toEqual(['Quad', 'Hexa', 'Single or dual'])
    expect(frameWarning(0, 1, [], 'Undefined', 'X')).toMatch(/^No frame is set/)
    expect(frameWarning(2, 4, [], 'Hexa', 'V-TAIL')).toBe("Hexa has no type V-TAIL, so its motors don't run. Pick one below.")
    expect(frameWarning(5, 1, [], 'Y6', 'X')).toBeUndefined()
  })
})
describe('the motors', () => {
  const quad = { FRAME_CLASS: 1, FRAME_TYPE: 1, SERVO1_FUNCTION: 33, SERVO2_FUNCTION: 34, SERVO3_FUNCTION: 35, SERVO4_FUNCTION: 36, SERVO5_FUNCTION: 0, SERVO6_FUNCTION: 4 }
  it('are in the order of a test, each with its output', () => {
    expect(motorsOf(params(quad), 2, layouts).map((m) => [m.letter, m.number, m.turns, m.servo])).toEqual([['A', 1, 'CCW', 1], ['B', 4, 'CW', 4], ['C', 2, 'CCW', 2], ['D', 3, 'CW', 3]])
    expect(motorsOf(params({ Q_FRAME_CLASS: 1, Q_FRAME_TYPE: 1, SERVO5_FUNCTION: 33 }), 1, layouts)[0]).toMatchObject({ servo: 5 })
    expect(motorsOf(params({ FRAME_CLASS: 6, FRAME_TYPE: 0 }), 4, layouts)).toEqual([])
    expect(motorsOf(params({}), 10, layouts)).toHaveLength(4)
    expect(motorsOf(params({ FRAME: 1 }), 13, layouts)).toHaveLength(6)
  })
  it('are found on outputs 17 to 32, motors 9 to 12 by functions of their own', () => {
    const twelve = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`SERVO${i + 17}_FUNCTION`, motorFunction(i + 1)]))
    const all = motorsOf(params({ FRAME_CLASS: 12, FRAME_TYPE: 1, ...twelve }), 2, layouts)
    expect(all).toHaveLength(12)
    expect(all.every((m) => m.servo === m.number + 16)).toBe(true)
    expect(assignMotor(params(twelve), all.find((m) => m.number === 9)!, 32)).toEqual([{ name: 'SERVO25_FUNCTION', value: 0 }, { name: 'SERVO32_FUNCTION', value: 82 }])
  })
  it('have a function each', () => {
    expect([1, 8, 9, 12, 13, 32].map(motorFunction)).toEqual([33, 40, 82, 85, 160, 179])
    expect([33, 40, 82, 85, 160, 179, 0, 41].map(motorOf)).toEqual([1, 8, 9, 12, 13, 32, 0, 0])
  })
  it('swap outputs when one is moved onto another’s, and free the old one otherwise', () => {
    const [a, b] = motorsOf(params(quad), 2, layouts)
    expect(assignMotor(params(quad), a!, 4)).toEqual([{ name: 'SERVO1_FUNCTION', value: 36 }, { name: 'SERVO4_FUNCTION', value: 33 }])
    expect(assignMotor(params(quad), a!, 5)).toEqual([{ name: 'SERVO1_FUNCTION', value: 0 }, { name: 'SERVO5_FUNCTION', value: 33 }])
    expect(assignMotor(params(quad), a!, 0)).toEqual([{ name: 'SERVO1_FUNCTION', value: 0 }])
    // A was spun and B turned
    expect(swapMotors(a!, b!)).toEqual([{ name: 'SERVO4_FUNCTION', value: 33 }, { name: 'SERVO1_FUNCTION', value: 36 }])
    expect(swapMotors(a!, a!)).toEqual([])
  })
})
describe('a test', () => {
  const spinning = (r: MotorTestRun, after: number) => r.spinning(after * 1000).toSorted().join(',')
  it('AMotorSpinsForItsTime', () => {
    const run = new MotorTestRun()
    expect(run.isRunning(0)).toBe(false)
    run.start(3, 2, 0)
    expect([spinning(run, 1.9), spinning(run, 2), run.isRunning(2000)]).toEqual(['3', '', false])
  })
  it('OneStartedWhileOthersSpinTakesThemWithIt', () => {
    const run = new MotorTestRun()
    run.start(1, 2, 0)
    run.start(2, 2, 1000)
    expect([spinning(run, 2.9), spinning(run, 3)]).toEqual(['1,2', ''])
    run.start(4, 2, 5000)
    expect(spinning(run, 6)).toBe('4')
    run.stop()
    expect(run.isRunning(6000)).toBe(false)
  })
  it('InOrderEachSpinsInTurnWithAPauseBetween', () => {
    const run = new MotorTestRun()
    run.startInOrder(4, 2, 0)
    expect([1, 2.5, 3.5, 10.9].map((s) => spinning(run, s))).toEqual(['1', '', '2', '4'])
    expect([run.isInOrder(2500), run.isRunning(11000)]).toEqual([true, false])
    // one started in the meantime goes on with the one that spins
    run.start(3, 2, 3500)
    expect([spinning(run, 5), run.isInOrder(5000)]).toEqual(['2,3', false])
  })
})
