/** Driving an output of the vehicle for a test: it is borrowed, its function set to none for as long. TP ConfigFixedWingMotorTest.cs, ConfigRadioOutput.cs. */
import type { DriveEnd } from '@tgcs/core/api/calibration.ts'
import { formatBorrowed, parseBorrowed } from '@tgcs/core/setup/fixed-wing-motors.ts'
import { functionOf, MAX_SERVOS } from '@tgcs/core/setup/motors.ts'
import type { ParamValues } from '@tgcs/core/setup/types.ts'
import { Button, Card, showMessage } from '../../../components/index.ts'
import { link, readSetting, useParams, useSelectedVehicle, useSetting, writeSetting } from '../../../stores/index.ts'
import { About, writeAll } from './parts.tsx'

export type BorrowSetting = 'FixedWingMotorTest_Borrowed' | 'ServoOutputTest_Borrowed'
/** Each output's function, a borrowed one's as it was. */
export function useFunctions(setting: BorrowSetting): Map<number, number> {
  const params = useParams(), v = useSelectedVehicle(), [text] = useSetting(setting, '')
  const lent = parseBorrowed(text)
  return new Map(Array.from({ length: MAX_SERVOS }, (_, i) => i + 1).filter((s) => params.has(`SERVO${s}_FUNCTION`)).map((s) => [s, functionOf(params, s) || ((lent?.sysid === v?.sysid && lent?.functions.get(s)) || 0)]))
}
export interface Drive { servo: number; path: [number, number][]; rest?: number }
/** What is borrowed is kept in the settings first: if the app goes down, it knows what to set back. */
export async function drive(vehicle: string, sysid: number, setting: BorrowSetting, functions: ReadonlyMap<number, number>, outputs: Drive[], onDriving: () => void): Promise<DriveEnd> {
  const before = parseBorrowed(readSetting(setting, ''))
  const lent = new Map([...(before?.sysid === sysid ? before.functions : []), ...outputs.flatMap(({ servo }): [number, number][] => { const f = functions.get(servo) ?? 0; return f === 0 ? [] : [[servo, f]] })])
  if (lent.size > 0) writeSetting(setting, formatBorrowed(sysid, lent))
  const end = await link.call('outputs.drive', { vehicle, outputs }, { onProgress: (p) => p.driving && onDriving() })
  writeSetting(setting, end.left.length > 0 ? formatBorrowed(sysid, new Map(end.left)) : null)
  return end
}
export async function tellDrive(end: DriveEnd, what: 'motor' | 'output'): Promise<void> {
  if (end.how === 'failed') await showMessage('Error', `${what === 'motor' ? 'Motor' : 'Output'} test failed: ${end.error ?? ''}`)
  if (end.left.length === 0) return
  const names = end.left.map(([s]) => `SERVO${s}_FUNCTION`).join(', ')
  await showMessage('Error', what === 'motor' ? `Couldn't set ${names} back after the motor test. The output has no function, so the motor won't run in flight: reconnect and open Motor Setup to set it back.`
    : `Couldn't set ${names} back after the output test. The output has no function, so it won't move in flight: reconnect and open Servo Output to set it back.`)
}
/** What a test left without a function. TP sets it back as the page opens; here that takes a press. */
export function LeftOver({ setting, testing }: { setting: BorrowSetting; testing: boolean }) {
  const params = useParams() as ParamValues, v = useSelectedVehicle(), [text, setText] = useSetting(setting, '')
  const lent = parseBorrowed(text)
  const left = lent && lent.sysid === v?.sysid ? [...lent.functions].filter(([s, f]) => f !== 0 && params.has(`SERVO${s}_FUNCTION`) && functionOf(params, s) === 0) : []
  if (testing || left.length === 0) return null
  return (
    <Card title="A test was cut short" active>
      <About>{left.map(([s]) => `Output ${s}`).join(', ')} {left.length === 1 ? 'was' : 'were'} left without a function, so what is on {left.length === 1 ? 'it' : 'them'} won&apos;t move in flight.</About>
      <div className="fx g8"><Button variant="primary" onClick={() => void writeAll(left.map(([s, f]) => ({ name: `SERVO${s}_FUNCTION`, value: f }))).then((ok) => ok && setText(null))}>Set It Back</Button><Button onClick={() => setText(null)}>Leave It</Button></div>
    </Card>
  )
}
