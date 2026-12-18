/** Ports TP ParamWriteByNameTests.cs, VehicleParamQueueTests.cs and ParamLoadProgressTests.cs. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ParamLoadProgress, ParamWriteQueue, VehicleParamQueue } from '../../src/params/queue.ts'
import { MAX_PASSES, writeBatch, writeByName, type BatchResult } from '../../src/params/write-by-name.ts'

/** A vehicle that takes writes to the parameters it has, and sets up the parameters an enable brings in after the pass that wrote it. */
class FakeVehicle {
  has: Set<string>
  readOnly = new Set<string>()
  brings: Record<string, string[]>
  passes: string[][] = []
  constructor(has: string[] = [], brings: Record<string, string[]> = {}) {
    this.has = new Set(has)
    this.brings = brings
  }
  write = (batch: [string, number][], pass: number): BatchResult => {
    expect(pass).toBe(this.passes.length + 1)
    this.passes.push(batch.map((b) => b[0]))
    const denied = new Set(batch.map((b) => b[0]).filter((n) => this.readOnly.has(n)))
    const written = new Set(batch.map((b) => b[0]).filter((n) => !denied.has(n) && this.has.has(n)))
    for (const n of written) for (const b of this.brings[n] ?? []) this.has.add(b)
    return { written, denied }
  }
}
const values = (...names: string[]) => new Map(names.map((n) => [n, 1]))

describe('ParamWriteByNameTests', () => {
  it('AnEnableBringsItsParametersInOnTheNextPass', async () => {
    const v = new FakeVehicle(['Q_TAILSIT_ENABLE', 'Q_ASSIST_SPEED'], { Q_TAILSIT_ENABLE: ['Q_M_PWM_MIN', 'Q_A_RAT_RLL_P'] })
    const o = await writeByName(values('Q_ASSIST_SPEED', 'Q_M_PWM_MIN', 'Q_A_RAT_RLL_P', 'Q_TAILSIT_ENABLE', 'NOT_A_PARAM'), v.write)
    expect(v.passes).toHaveLength(3)
    expect(v.passes[0]![0]).toBe('Q_TAILSIT_ENABLE')
    expect(o.written).toEqual(['Q_ASSIST_SPEED', 'Q_A_RAT_RLL_P', 'Q_M_PWM_MIN', 'Q_TAILSIT_ENABLE'])
    expect(o.missing).toEqual(['NOT_A_PARAM'])
  })
  it('AnyEnablesHiddenParametersGoInOnTheFirstPass', async () => {
    const v = new FakeVehicle(['OSD2_ENABLE', 'OSD2_ALTITUDE_EN', 'OSD2_BAT_VOLT_EN', 'BATT2_MONITOR'])
    const o = await writeByName(values('OSD2_ALTITUDE_EN', 'OSD2_BAT_VOLT_EN', 'BATT2_MONITOR', 'BATT2_VOLT_PIN'), v.write)
    expect(v.passes).toHaveLength(2)
    expect(o.written).toEqual(['BATT2_MONITOR', 'OSD2_ALTITUDE_EN', 'OSD2_BAT_VOLT_EN'])
    expect(o.missing).toEqual(['BATT2_VOLT_PIN'])
  })
  it('ReadOnlyParametersAreRefusedAndNotSentAgain', async () => {
    const v = new FakeVehicle(['A', 'STAT_BOOTCNT'])
    v.readOnly.add('STAT_BOOTCNT')
    const o = await writeByName(values('A', 'STAT_BOOTCNT', 'B'), v.write)
    expect(o.denied).toEqual(['STAT_BOOTCNT'])
    expect(v.passes[1]).not.toContain('STAT_BOOTCNT')
    expect(o.missing).toEqual(['B'])
  })
  it('APassWritingNothingEndsIt', async () => {
    const v = new FakeVehicle()
    const o = await writeByName(values('A', 'B'), v.write)
    expect([v.passes.length, o.missing]).toEqual([1, ['A', 'B']])
  })
  it('PassesStopAtTheMost', async () => {
    const enable = (i: number) => `E${i}_ENABLE`
    const all = [1, 2, 3, 4, 5, 6, 7, 8]
    const v = new FakeVehicle([enable(1)], Object.fromEntries(all.slice(0, 7).map((i) => [enable(i), [enable(i + 1)]])))
    const o = await writeByName(values(...all.map(enable)), v.write)
    expect([v.passes.length, o.written.length, o.missing.length]).toEqual([MAX_PASSES, MAX_PASSES, 8 - MAX_PASSES])
  })
  it('CanceledBeforeAPassWritesNothing', async () => {
    const v = new FakeVehicle(['A'])
    const o = await writeByName(values('A'), v.write, AbortSignal.abort())
    expect([o.canceled, v.passes.length, o.missing]).toEqual([true, 0, ['A']])
  })
})

describe('a pass over a link', () => {
  afterEach(() => void vi.useRealTimers())
  it('sends again what has no answer, three times in all, and tells refusals apart', async () => {
    vi.useFakeTimers()
    const sent: string[] = []
    let answer: (name: string, error?: number) => void = () => {}
    let stopped = false
    const port = {
      set: (n: string) => {
        sent.push(n)
        if (n === 'A') answer('A')
        if (n === 'LATE' && sent.filter((s) => s === n).length === 2) answer('LATE')
        if (n === 'DENIED') answer(n, 3)
        if (n === 'NONE') answer(n, 1)
      },
      onAnswer: (f: typeof answer) => {
        answer = f
        return () => (stopped = true)
      },
    }
    const done = writeBatch(port, [['A', 1], ['LATE', 1], ['DENIED', 1], ['NONE', 1], ['SILENT', 1]], 1)
    await vi.runAllTimersAsync()
    const r = await done
    expect([...r.written].sort()).toEqual(['A', 'LATE'])
    expect([...r.denied]).toEqual(['DENIED'])
    expect(sent).toEqual(['A', 'LATE', 'DENIED', 'NONE', 'SILENT', 'LATE', 'SILENT', 'SILENT'])
    expect(stopped).toBe(true)
  })
  it('stops sending when it is canceled', async () => {
    const stop = new AbortController()
    const sent: string[] = []
    const port = { set: (n: string) => (sent.push(n), stop.abort()), onAnswer: () => () => {} }
    await writeBatch(port, [['A', 1], ['B', 1]], 2, undefined).catch(() => {})
    sent.length = 0
    await writeBatch({ ...port }, [['A', 1], ['B', 1]], 1, stop.signal)
    expect(sent).toEqual([])
  }, 20000)
})

const port = {}
const one = { n: 1 }
const two = { n: 2 }
const three = { n: 3 }
const queued = () => {
  const q = new VehicleParamQueue<object, object>()
  q.enqueue(port, 1, 1, one)
  q.enqueue(port, 2, 1, two)
  q.enqueue(port, 3, 1, three)
  return q
}
describe('VehicleParamQueueTests', () => {
  it('VehiclesAreDownloadedInTheOrderQueued', () => {
    const q = queued()
    expect([q.dequeue()?.vehicle, q.dequeue()?.vehicle, q.dequeue()?.vehicle, q.dequeue()]).toEqual([one, two, three, undefined])
  })
  it('AVehicleIsOnlyQueuedOnce', () => {
    const q = queued()
    q.enqueue(port, 2, 1, two)
    expect(q.pendingCount).toBe(3)
  })
  it('TheVehicleSwitchedToGoesFirst', () => {
    const q = queued()
    q.enqueue(port, 3, 1, three, true)
    expect([q.dequeue()?.vehicle, q.dequeue()?.vehicle]).toEqual([three, one])
  })
  it('AVehicleBeingDownloadedIsLeftAlone', () => {
    const q = queued()
    const loading = q.dequeue()
    expect(q.enqueue(port, 1, 1, one, true)).toBe(loading)
    expect(q.stateOf(port, 1, 1, one)).toBe('loading')
    expect(q.dequeue()?.vehicle).toBe(two)
  })
  it('ALoadedVehicleIsNotQueuedAgain', () => {
    const q = queued()
    q.complete(q.dequeue()!)
    q.enqueue(port, 1, 1, one, true)
    expect(q.stateOf(port, 1, 1, one)).toBe('loaded')
    expect(q.dequeue()?.vehicle).toBe(two)
  })
  it('AFailedDownloadIsTriedOnceMoreAfterTheOthers', () => {
    const q = queued()
    q.fail(q.dequeue()!)
    expect(q.stateOf(port, 1, 1, one)).toBe('pending')
    expect([q.dequeue()?.vehicle, q.dequeue()?.vehicle]).toEqual([two, three])
    const again = q.dequeue()!
    expect(again.vehicle).toBe(one)
    q.fail(again)
    expect(q.stateOf(port, 1, 1, one)).toBe('failed')
    expect(q.dequeue()).toBeUndefined()
  })
  it('AnInterruptedDownloadGoesBackToTheFront', () => {
    const q = queued()
    q.requeue(q.dequeue()!)
    expect(q.stateOf(port, 1, 1, one)).toBe('pending')
    expect(q.dequeue()?.vehicle).toBe(one)
  })
  it('AVehicleWithoutMavftpIsLeftForTheSwitch', () => {
    const q = queued()
    q.needsManual(q.dequeue()!)
    expect(q.stateOf(port, 1, 1, one)).toBe('needs-manual')
    expect(q.dequeue()?.vehicle).toBe(two)
  })
  it('AReconnectedVehicleStartsAgain', () => {
    const q = queued()
    q.complete(q.dequeue()!)
    const again = {}
    expect(q.stateOf(port, 1, 1, again)).toBe('none')
    q.enqueue(port, 1, 1, again)
    expect([q.stateOf(port, 1, 1, again), q.stateOf(port, 1, 1, one)]).toEqual(['pending', 'none'])
  })
  it('AClosedPortForgetsItsVehicles', () => {
    const q = queued()
    const elsewhere = {}
    q.enqueue({ other: true }, 1, 1, elsewhere)
    q.reset(port)
    expect(q.stateOf(port, 1, 1, one)).toBe('none')
    expect(q.dequeue()?.vehicle).toBe(elsewhere)
    expect(q.dequeue()).toBeUndefined()
  })
  it('AVehicleTheConnectDownloadsIsNotQueued', () => {
    const q = new VehicleParamQueue<object, object>()
    q.track(port, 1, 1, one, 'loading')
    q.enqueue(port, 1, 1, one)
    expect(q.stateOf(port, 1, 1, one)).toBe('loading')
    expect(q.dequeue()).toBeUndefined()
  })
})

describe('ParamWriteQueue', () => {
  it('writes one at a time, and only the last value of one that waits', async () => {
    const sent: string[] = []
    let going = 0
    const q = new ParamWriteQueue(async (n, v) => {
      expect(++going).toBe(1)
      await Promise.resolve()
      sent.push(`${n}=${v}`)
      going--
      if (n === 'BAD') throw new Error('no answer')
    })
    const results = await Promise.all([q.write('A', 1), q.write('B', 1), q.write('B', 2), q.write('BAD', 1), q.write('C', 1)])
    expect(sent).toEqual(['A=1', 'B=2', 'BAD=1', 'C=1'])
    expect(results).toEqual([true, true, true, false, true])
  })
  it('holds delayed writes back until none has come for that long', async () => {
    vi.useFakeTimers()
    const sent: string[] = []
    const q = new ParamWriteQueue(async (n, v) => sent.push(`${n}=${v}`))
    for (const v of [1, 2, 3]) {
      void q.write('A', v, 500)
      await vi.advanceTimersByTimeAsync(400)
    }
    expect(sent).toEqual([])
    await vi.advanceTimersByTimeAsync(200)
    expect(sent).toEqual(['A=3'])
    void q.write('A', 4, 500)
    q.flush()
    await vi.runAllTimersAsync()
    expect(sent).toEqual(['A=3', 'A=4'])
    vi.useRealTimers()
  })
})

describe('ParamLoadProgressTests', () => {
  it('NoPercentageUntilThereIsSomethingToMeasure', () => {
    const p = new ParamLoadProgress()
    expect(p.percent).toBe(-1)
    p.ftpRequested()
    expect(p.percent).toBe(-1)
    p.fileProgress(-1)
    expect(p.stage).toBe('ftp-opening')
    p.fileProgress(40)
    expect([p.stage, p.percent]).toEqual(['ftp-downloading', 40])
    p.fileReceived(1000)
    expect([p.percent, p.received]).toEqual([100, 1000])
  })
  it('TheStreamedListCountsTheParametersIn', () => {
    const p = new ParamLoadProgress()
    p.listRequested()
    expect([p.method, p.percent]).toEqual(['list', -1])
    p.got(250, 1000)
    expect(p.percent).toBe(25)
    p.finished(1000)
    expect(p.percent).toBe(100)
  })
  it('Durations', () => {
    expect([0.42, 12.7, 65.2].map(ParamLoadProgress.duration)).toEqual(['0.4 s', '12 s', '1:05'])
  })
})
