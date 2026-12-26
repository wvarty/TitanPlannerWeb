import './tuning.css'
import { useState } from 'react'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { ATERYX } from '@tgcs/core/tuning/pages.ts'
import { Button, Card, confirm, showMessage, toast } from '../../../components/index.ts'
import { HudPane } from '../../../fly/hud/HudPane.tsx'
import { link, readField, useSelectedKey } from '../../../stores/index.ts'
import { TuningView } from './TuningView.tsx'

const airborne = (vehicle: VehicleKey) => (readField('airspeed', vehicle) ?? 0) > 7 || (readField('groundspeed', vehicle) ?? 0) > 10
/** Sends one once the vehicle is on the ground; says what it answered. TP ConfigAteryx.cs, ConfigAteryxSensors.cs. */
export async function groundCommand(vehicle: VehicleKey, command: number, param: number, done: string, failed = 'The Command failed to execute', ask?: string): Promise<void> {
  if (airborne(vehicle)) return showMessage('Error', 'Unable - UAV airborne')
  if (ask !== undefined && !(await confirm({ title: 'Read Flash', text: ask, action: 'Reset', danger: true }))) return
  // it may have taken off while it was asked about
  if (airborne(vehicle)) return showMessage('Error', 'Unable - UAV airborne')
  try {
    const r = await link.call('vehicle.command', { vehicle, command, params: [param], requireAck: true })
    if (r.outcome === 'accepted') toast({ tone: 'success', title: done })
    else void showMessage('Error', `${failed} (${r.text})`)
  } catch (e) {
    void showMessage('Error', `${failed}\n${e instanceof Error ? e.message : String(e)}`)
  }
}
function useCommand() {
  const vehicle = useSelectedKey()
  const [busy, setBusy] = useState(false)
  return [busy, async (...what: Parameters<typeof groundCommand> extends [unknown, ...infer R] ? R : never) => {
    setBusy(true)
    await groundCommand(vehicle!, ...what)
    setBusy(false)
  }] as const
}
export function AteryxPids() {
  const [busy, send] = useCommand()
  return <TuningView title="Ateryx Pids" page={ATERYX} buttons={<>
    <Button busy={busy} onClick={() => void send(MAV_CMD.PREFLIGHT_STORAGE, 0, 'Written to flash')}>Write Flash</Button>
    <Button busy={busy} onClick={() => void send(MAV_CMD.PREFLIGHT_STORAGE, 1, 'Reset to factory defaults. Press Refresh to see them.', undefined, 'Reset Flash to Factory Defaults?')}>Read Flash</Button>
  </>} />
}
export function AteryxSensors() {
  const [busy, send] = useCommand()
  return (
    <>
      <h1 className="h1">Ateryx Zero Sensors</h1>
      <div style={{ width: 'min(520px,100%)', aspectRatio: '4/3', position: 'relative', display: 'flex' }}><HudPane /></div>
      <Card title="Zero the sensors" style={{ maxWidth: 520 }}>
        <p className="t2">With the aircraft level and still, on the ground.</p>
        <div className="fx g8">
          <Button busy={busy} onClick={() => void send(MAV_CMD.PREFLIGHT_CALIBRATION, 2, 'The attitude is zeroed', 'Failed to Zero Attitude')}>Zero Attitude</Button>
          <Button busy={busy} onClick={() => void send(MAV_CMD.PREFLIGHT_CALIBRATION, 1, 'The pressure is zeroed')}>Zero Pressure</Button>
        </div>
      </Card>
    </>
  )
}
