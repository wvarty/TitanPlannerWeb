import './dataflash.css'
import { Button, cx, ProgressBar } from '../components/index.ts'
import { useParam } from '../stores/index.ts'
import { stopJob, streamLog, useDataflash } from './vehicle-logs.ts'
import { showInFolder } from './open.tsx'

/** LOG_BACKEND_TYPE's bit for MAVLink. ArduPilot AP_Logger.h Backend_Type */
const MAVLINK = 2
/** TP's Remote DataFlash Log (Utilities/RemoteLog.cs), which it starts with no word of how it goes. */
export default function RemoteLog() {
  const { job, status, lastFile } = useDataflash()
  const backend = useParam('LOG_BACKEND_TYPE')?.value
  const on = job?.kind === 'stream'
  return (
    <div className="col g12">
      <span className="t2">The vehicle sends its log to this computer as it flies. Its LOG_BACKEND_TYPE must include MAVLink, and with LOG_DISARMED at 0 it sends nothing until it is armed.</span>
      {backend !== undefined && (backend & MAVLINK) === 0 && <span className="yl">LOG_BACKEND_TYPE is {backend}, without MAVLink: this vehicle will send no log.</span>}
      {on && <ProgressBar value={-1} label="Streaming the log" />}
      {status && <span className={cx('s12', status.tone === 'error' ? 'rd' : 't2')} role="status">{status.text}</span>}
      <div className="fx g8">
        {on ? <Button variant="primary" busy={job.stopping} onClick={stopJob}>Stop and Save</Button> : <Button variant="primary" disabled={job !== undefined} onClick={() => void streamLog()}>Start</Button>}
        {lastFile && <Button onClick={() => showInFolder(lastFile)}>Open Log Folder</Button>}
      </div>
    </div>
  )
}
