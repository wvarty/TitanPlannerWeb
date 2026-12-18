/** The checks of TP's LogAnalyzer, each on a log made for it. */
import { describe, expect, it } from 'vitest'
import { analyzeLog } from '../../src/logs/analysis.ts'
import { drain } from '../../src/logs/format.ts'
import { BinLog } from '../../src/logs/bin.ts'
import { TextLog } from '../../src/logs/text.ts'
import { TlogLog } from '../../src/logs/tlog.ts'
import { telemetryLog } from './writer.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const FORMATS = `FMT, 1, 0, MSG, QZ, TimeUS,Message
FMT, 2, 0, EV, QB, TimeUS,Id
FMT, 3, 0, ERR, QBB, TimeUS,Subsys,ECode
FMT, 4, 0, CTUN, Qffh, TimeUS,ThO,BAlt,CRt
FMT, 5, 0, ATT, Qff, TimeUS,Roll,Pitch
FMT, 6, 0, MODE, QMB, TimeUS,Mode,ModeNum
FMT, 7, 0, IMU, QBfff, TimeUS,I,AccX,AccY,AccZ
FMT, 8, 0, MAG, Qhhhhhh, TimeUS,MagX,MagY,MagZ,OfsX,OfsY,OfsZ
FMT, 9, 0, PARM, QNf, TimeUS,Name,Value
FMT, 10, 0, RCOU, QHHHHH, TimeUS,C1,C2,C3,C4,C5
FMT, 11, 0, PM, QHHI, TimeUS,NLon,NL,MaxT
FMT, 12, 0, POWR, Qf, TimeUS,Vcc
FMT, 13, 0, GPS, QBBIHBcLLef, TimeUS,I,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd
FMT, 14, 0, OF, QBffff, TimeUS,Qual,flowX,flowY,bodyX,bodyY
FMT, 15, 0, ATUN, QB, TimeUS,Axis
FMT, 16, 0, ATDE, Qf, TimeUS,Angle
FMT, 17, 0, IMU2, Qfff, TimeUS,AccX,AccY,AccZ
`
const VEHICLE = 'MSG, 1000, ArduCopter V4.6.0 (1234abcd)\nMSG, 1000, Frame: QUAD/X\n'
const OFFSETS = 'PARM, 1, COMPASS_OFS_X, 10\nPARM, 1, COMPASS_OFS_Y, 10\nPARM, 1, COMPASS_OFS_Z, 10\n'
const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('\n') + '\n'
const analyze = (text: string) => drain(analyzeLog(TextLog.from(new TextEncoder().encode(FORMATS + VEHICLE + text)), 'x.log', 1024 * 1024))
const result = (name: string, text: string) => {
  const { status, message } = analyze(text).tests.find((t) => t.name === name)!
  return message ? `${status} ${message}` : status
}

describe('Auto Analysis', () => {
  it('TestBrownout', () => {
    const flying = 'EV, 1, 10\nCTUN, 2, 0.5, 12.5, 0\n'
    expect(result('Brownout', flying)).toBe('FAIL Truncated Log? Ends while armed at altitude 12.50m')
    expect(result('Brownout', `${flying}EV, 3, 11\n`)).toBe('GOOD')
    expect(result('Brownout', '')).toBe('UNKNOWN No CTUN log data')
  })
  it('TestEmpty', () => {
    expect(result('Empty', 'CTUN, 2, 0.1, 0, 0\n')).toBe('FAIL Empty log? Throttle never above 20%')
    expect(result('Empty', 'CTUN, 2, 0.3, 0, 0\n')).toBe('GOOD')
  })
  it('TestEvents', () => {
    expect(result('Event/Failsafe', '')).toBe('GOOD')
    expect(result('Event/Failsafe', 'ERR, 1, 9, 1\n')).toBe('WARN ERR found: FENCE')
    expect(result('Event/Failsafe', 'ERR, 1, 9, 1\nERR, 1, 6, 1\nERR, 2, 6, 0\nERR, 1, 12, 1\n')).toBe('FAIL ERRs found: FENCE FS_BATT CRASH')
  })
  it('TestGPSGlitch', () => {
    const gps = (sats: number, hdop: number) => `GPS, 1, 0, 3, 1000, 2300, ${sats}, ${hdop}, 1, 1, 1, 0\n`
    expect(result('GPS', gps(12, 0.8))).toBe('GOOD')
    expect(result('GPS', gps(12, 0.8) + gps(5, 3.5))).toBe('WARN Min satellites: 5, Max HDop: 3.5')
    expect(result('GPS', gps(4, 1))).toBe('FAIL Min satellites: 4, Max HDop: 1')
    expect(result('GPS', `${gps(12, 1)}ERR, 1, 11, 2\n`)).toBe('FAIL GPS glitch errors found (1)\nMin satellites: 12, Max HDop: 1')
  })
  it('TestCompass', () => {
    const mag = (x: number, ofs = 10) => `MAG, 1, ${x}, 0, 0, ${ofs}, 0, 0\n`
    expect(result('Compass', mag(400))).toBe("FAIL 'COMPASS_OFS_X' not found")
    expect(result('Compass', OFFSETS + mag(400) + mag(404))).toBe('GOOD mag_field interference within limits (1.00%)')
    expect(result('Compass', OFFSETS + mag(400) + mag(520))).toBe('WARN Moderate change in mag_field (30.00%)')
    expect(result('Compass', OFFSETS + mag(400, 600) + mag(600))).toBe('FAIL FAIL: Large compass offset in MAG data (X:600.00, Y:0.00, Z:0.00)\nLarge change in mag_field (50.00%)\nMax mag field length (600.00) > recommended (550.00)')
    expect(result('Compass', OFFSETS + mag(400) + mag(0))).toBe('WARN mag_field interference within limits (0.00%)\nAll zeros found in MAG X/Y/Z log data')
  })
  it('TestVibration', () => {
    const hover = (seconds: number, g: number) => `MODE, 1, Loiter, 5\n${many(seconds * 10, (i) => `IMU, ${1000 + i * 100_000}, 0, ${i % 2 ? g : -g}, 0, -9.8`)}`
    expect(result('Vibration', hover(20, 0.5))).toBe('GOOD Good vibration values (X:1.00g, Y:0.00g, Z:0.00g)')
    expect(result('Vibration', hover(20, 1))).toBe('WARN Vibration slightly high (X:2.00g, Y:0.00g, Z:0.00g)')
    expect(result('Vibration', hover(20, 2))).toBe('FAIL Vibration too high (X:4.00g, Y:0.00g, Z:0.00g)')
    expect(result('Vibration', hover(5, 2))).toBe('UNKNOWN No stable LOITER log data found')
  })
  it('TestMotorBalance', () => {
    const out = (c1: number) => `PARM, 1, MOT_PWM_MIN, 1000\nPARM, 1, MOT_PWM_MAX, 2000\n${many(5, () => 'RCOU, 1, 1000, 1000, 1000, 1000, 1900')}${many(10, () => `RCOU, 1, ${c1}, 1500, 1500, 1500, 1900`)}`
    expect(result('Motor Balance', out(1510))).toBe('GOOD Motor channel averages = [1510, 1500, 1500, 1500]\nAverage motor output = 1503\nDifference between min and max motor averages = 10')
    expect(result('Motor Balance', out(1600))).toMatch(/^WARN/)
    expect(result('Motor Balance', out(1700))).toMatch(/^FAIL/)
  })
  it('TestPerformance', () => {
    expect(result('PM', 'PM, 1, 10, 4000, 3000\n')).toBe('GOOD')
    expect(result('PM', 'PM, 1, 320, 4000, 3000\n')).toMatch(/^WARN 1 slow loop lines found, max 8.00% on line \d+$/)
    expect(result('PM', 'PM, 1, 480, 4000, 3000\n')).toMatch(/^FAIL 1 slow loop lines found, max 12.00%/)
  })
  it('TestVCC', () => {
    expect(result('VCC', 'POWR, 1, 5\nPOWR, 1, 5.1\n')).toBe('GOOD')
    expect(result('VCC', 'POWR, 1, 5\nPOWR, 1, 5.5\n')).toBe('WARN VCC min/max diff 0.5v, should be <0.3v')
    expect(result('VCC', 'POWR, 1, 4.5\nPOWR, 1, 4.6\n')).toBe('FAIL VCC below minimum of 4.6v (4.5v)')
  })
  it('TestThrust', () => {
    const climb = (rate: number, n = 60, roll = 0) => `ATT, 1, ${roll}, 0\n${many(n, () => `CTUN, 1, 0.8, 5, ${rate}`)}CTUN, 1, 0.1, 5, 0\n`
    expect(result('Thrust', climb(200))).toBe('GOOD')
    expect(result('Thrust', climb(80))).toBe('WARN Avg climb rate 80.00 cm/s for throttle avg 800')
    expect(result('Thrust', climb(10))).toBe('FAIL Avg climb rate 10.00 cm/s for throttle avg 800')
    expect(result('Thrust', climb(10, 40))).toBe('GOOD')
    expect(result('Thrust', climb(10, 60, 30))).toBe('GOOD')
  })
  it('TestPitchRollCoupling', () => {
    const lean = (mode: string, alt: number) => `PARM, 1, ANGLE_MAX, 3000\nCTUN, 1, 0.5, ${alt}, 0\nMODE, 1, ${mode}, ${mode === 'Acro' ? 1 : 0}\nATT, 2, 5, -60\n`
    expect(result('Pitch/Roll', lean('Stabilize', 10))).toMatch(/^FAIL Pitch \(-60.00, line \d+\) > maximum lean angle \(30.00\)$/)
    expect(result('Pitch/Roll', lean('Stabilize', 1))).toBe('GOOD')
    expect(result('Pitch/Roll', lean('Acro', 10))).toBe('GOOD')
  })
  it('TestAutotune', () => {
    expect(result('Autotune', 'EV, 1, 30\n')).toBe('UNKNOWN No ATDE log data')
    expect(result('Autotune', 'ATUN, 1, 0\nATDE, 1, 0\nEV, 1, 30\nEV, 2, 34\nEV, 3, 30\nEV, 4, 33\nEV, 5, 37\n')).toMatch(/^GOOD \[-\] Autotune \d+-\d+\n\[\+\] Autotune \d+-\d+$/)
  })
  it('TestIMUMatch', () => {
    const both = (d: number) => many(400, (i) => `IMU, ${i * 100_000}, 0, 0, 0, -9.8\nIMU2, ${i * 100_000}, ${d}, 0, -9.8`)
    expect(result('IMU Mismatch', both(0.1))).toBe('GOOD (Mismatch: 0.10, WARN: 0.75, FAIL: 1.50)')
    expect(result('IMU Mismatch', both(1))).toMatch(/^WARN Check vibration or accelerometer calibration/)
    expect(result('IMU Mismatch', both(2))).toMatch(/^FAIL/)
    expect(result('IMU Mismatch', 'IMU, 1, 0, 0, 0, 0\n')).toBe('NA No IMU2')
  })
  it('TestNaN', () => {
    expect(result('NaNs', 'ATT, 1, NaN, 0\nATT, 1, NaN, 0\n')).toBe('FAIL Found NaN in ATT.Roll')
    expect(result('NaNs', 'ATT, 1, 1, 0\n')).toBe('GOOD')
  })
  it('TestParams', () => {
    expect(result('Parameters', 'PARM, 1, A, 1\n')).toBe('GOOD')
    expect(result('Parameters', 'PARM, 1, A, NaN\nPARM, 1, THR_MIN, 300\n')).toBe('FAIL Bad parameters found:\nA is NaN\nTHR_MIN set to 300.0, expecting less than 200')
  })
  it('TestDupeLogData', () => {
    const att = (n: number, k: number) => many(n, (i) => `ATT, ${i}, 0, ${((i * 37) % 1009) + k}`)
    expect(result('Dupe Log Data', att(500, 0))).toBe('GOOD')
    expect(result('Dupe Log Data', att(500, 0) + att(500, 0))).toMatch(/^FAIL Duplicate data chunks found in log \(\d+ and \d+\)$/)
  })
  it('TestFlow', () => {
    const scaler = 'PARM, 1, FLOW_FXSCALER, 0\nPARM, 1, FLOW_FYSCALER, 0\n'
    const fly = (slope: number) => many(600, (i) => {
      const body = Math.sin(i / 10)
      return `ATT, ${i * 20_000}, ${30 * Math.sin(i / 10)}, ${30 * Math.sin(i / 10)}\nOF, ${i * 20_000 + 10}, 200, ${body * slope}, ${body}, ${body}, ${body}`
    })
    expect(result('OpticalFlow', '')).toBe('NA No OF log data')
    expect(result('OpticalFlow', scaler + fly(1.25))).toBe('GOOD Set FLOW_FXSCALER to -200\nSet FLOW_FYSCALER to 0\n\nFLOW_FXSCALER 1STD = 0\nFLOW_FYSCALER 1STD = 0')
    expect(result('OpticalFlow', `${scaler}ATT, 1, 0, 0\nOF, 1, 200, 0, 0, 0, 0\n`)).toBe('FAIL FAIL: insufficient roll data points')
  })
  it('writes the report TP shows', () => {
    const bytes = readFileSync(join(import.meta.dirname, '../../../../testdata/logs/copter-flight.bin'))
    const { text, facts } = drain(analyzeLog(BinLog.from(bytes), 'copter-flight.bin', bytes.length))
    expect(facts.slice(0, 4).map((f) => f.value)).toEqual(['0.58mb (14149 lines)', '0:02:30', 'ArduCopter2 (QUAD/PLUS)', 'ArduCopter V4.7.2 (fb773567)'])
    expect(text).toContain('Dataflash log analysis report for file: copter-flight.bin')
    expect(text).toContain('\n                   GPS:  GOOD\n')
    expect(text).not.toContain('OpticalFlow')
    expect(() => drain(analyzeLog(TlogLog.from(telemetryLog()), 'x.tlog', 1))).toThrow('dataflash')
  })
})
