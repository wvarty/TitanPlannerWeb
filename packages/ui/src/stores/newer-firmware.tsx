/** After a connect, the newest official firmware is named when it is newer than the vehicle's. TP MainV2.cs doConnect and Common.MessageShowAgain. */
import { useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import type { NewerFirmware } from '@tgcs/core/firmware/newer.ts'
import { Button, LinkButton } from '../components/Button.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { ask } from '../components/dialogs.tsx'
import { desktop, services } from './clients.ts'
import { readSetting, writeSetting } from './settings.ts'
import { useVehicles } from './vehicles.ts'

export const RELEASE_NOTES = 'https://discuss.ardupilot.org/tags/stable-release'
/** TP Strings.NewFirmware + "-" + type + " " + version: also what "Show me again" is kept by, so a still newer one is shown */
export const noticeTitle = (n: NewerFirmware): string => `New Firmware-${n.vehicleType} ${n.version}`
/** TP Common.MessageShowAgain */
export const showAgainKey = (title: string): string => `SHOWAGAIN_${title.replace(/[ +\-.]/g, '_')}`
/** TP's text: Strings.NewFirmwareA, type and version, Strings.Pleaseup */
export const noticeText = (n: NewerFirmware): string => `New firmware available\n${n.vehicleType} ${n.version}\nPlease upgrade`

/** the version string comes with the banner, a moment after the heartbeat */
const WAIT = 30_000

export async function checkNewerFirmware(vehicle: VehicleInfo): Promise<void> {
  const end = Date.now() + WAIT
  let v = vehicle
  while (!v.versionString && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500))
    const now = useVehicles.getState().vehicles[vehicle.key]
    if (!now) return
    v = now
  }
  if (!v.versionString) return
  // TP: any failure, as no internet, is quiet
  const newer = await services.call('firmware.newer', { versionString: v.versionString }).catch(() => null)
  if (!newer) return
  const title = noticeTitle(newer), key = showAgainKey(title)
  if (!readSetting(key, true)) return
  await ask<void>((done) => <Notice title={title} text={noticeText(newer)} onClose={(again) => { if (!again) writeSetting(key, false); done() }} />)
}

function Notice({ title, text, onClose }: { title: string; text: string; onClose(again: boolean): void }) {
  // TP keeps the tick as it changes, also when the window is closed
  const [again, setAgain] = useState(true)
  return (
    <Dialog
      title={title} width={420} onClose={() => onClose(again)}
      footer={<>
        <Button variant="primary" data-autofocus onClick={() => onClose(again)}>OK</Button>
        <span className="grow" />
        <Checkbox small checked={again} onChange={setAgain}>Show me again?</Checkbox>
      </>}
    >
      <p className="msg-text">{text}</p>
      <LinkButton onClick={() => void desktop.call('shell.openExternal', { url: RELEASE_NOTES })}>Release Notes</LinkButton>
    </Dialog>
  )
}
