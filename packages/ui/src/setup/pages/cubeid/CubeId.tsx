/** SETUP, CubeID Update. TP ConfigCubeID.cs. */
import { MAV_COMPONENT } from '@tgcs/core/mavlink/index.ts'
import type { Progress } from '@tgcs/core/api/link.ts'
import { useState } from 'react'
import { Button, Card, Checkbox, confirm, ProgressBar, showError, showMessage } from '../../../components/index.ts'
import { desktop, link, services, useParams, useSelectedVehicle } from '../../../stores/index.ts'
import { ParamRow, Setting, SetupPage } from '../mandatory/parts.tsx'

export default function CubeId() {
  const vehicle = useSelectedVehicle(), params = useParams()
  const picked = vehicle?.compid === MAV_COMPONENT.MAV_COMP_ID_ODID_TXRX_1
  const [slow, setSlow] = useState(false)
  const [job, setJob] = useState<{ progress: Progress; stop: () => void }>()

  const update = async (path?: string) => {
    if (!vehicle) return
    const stop = new AbortController()
    const onProgress = (progress: Progress) => setJob({ progress, stop: () => stop.abort() })
    try {
      onProgress({ percent: -1, text: 'Getting the firmware' })
      const { name, data } = await services.call('firmware.cubeId', { ...(path && { path }) }, { signal: stop.signal, onProgress })
      if (!(await confirm({ title: 'CubeID Update', text: `Update the CubeID (system ${vehicle.sysid}) with ${name}, ${Math.round(data.length / 1024)} KB?${slow ? '\nThis link changes to 57600 baud.' : ''}`, action: 'Update it' }))) return
      await link.call('cubeid.update', { vehicle: vehicle.key, data, slow }, { signal: stop.signal, onProgress })
      await showMessage('CubeID Update', 'The CubeID has the whole firmware, and restarts with it.')
    } catch (e) {
      await showError('CubeID Update', e)
    } finally {
      setJob(undefined)
    }
  }
  const file = async () => {
    const path = await desktop.call('file.choosePath', { title: 'CubeID firmware', directory: false, filters: [{ name: 'Firmware', extensions: ['bin'] }] })
    if (path) await update(path)
  }
  return (
    <SetupPage title="CubeID Update">
      <Card title="Update the CubeID">
        <Setting name={<span className="b">1. Pass its port through</span>} hint="Have the autopilot pass this link through to the port the CubeID is wired to. Set these with the autopilot picked." />
        {params.has('SERIAL_PASS2') ? <>
          <ParamRow title="Port the CubeID is on" of="SERIAL_PASS2" indent width={220} />
          <ParamRow title="Timeout" of="SERIAL_PASSTIMO" indent unit="s" min={0} max={60} />
        </> : <p className="t3 s12" style={{ paddingLeft: 18 }}>{picked ? 'These are the autopilot\'s: pick it at the top right to change them.' : 'The connected vehicle has no serial passthrough.'}</p>}
        <Setting indent name={<Checkbox checked={slow} onChange={setSlow}>Run the port at 57600 baud</Checkbox>} />
        <Setting name={<span className="b">2. Pick the CubeID</span>} hint="Pick its Remote ID component in the list of vehicles at the top right."><span className={picked ? 'gn b' : 'yl b'}>{picked ? 'Picked' : 'Not picked'}</span></Setting>
        <Setting name={<span className="b">3. Update it</span>} hint="To CubePilot's latest firmware, or to a file of your own.">
          <Button variant="primary" disabled={!picked || !!job} onClick={() => void update()}>Latest firmware</Button>
          <Button disabled={!picked || !!job} onClick={() => void file()}>From a file</Button>
        </Setting>
        {job && <div className="col g6"><ProgressBar large label="Update" value={job.progress.percent} /><div className="fx g8"><span className="s12 t2 grow" role="status">{job.progress.text}</span><Button size="small" onClick={job.stop}>Cancel</Button></div></div>}
      </Card>
    </SetupPage>
  )
}
