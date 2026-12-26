/** The logs on the vehicle: listed, downloaded and erased, and the tools for logs on this computer. TP Controls/Logs/DataflashLogs.cs. */
import './dataflash.css'
import { useState } from 'react'
import type { VehicleLog } from '@tgcs/core/api/logs.ts'
import { Button, Checkbox, cx, EmptyState, IconButton, LinkButton, MenuButton, ProgressBar, showError, VirtualTable, type Column, type MenuEntry } from '../components/index.ts'
import { sizeText } from '../fly/tlogs/log-index.ts'
import { desktop, useField, useSelectedKey } from '../stores/index.ts'
import { appWindows } from '../windows/registry.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { downloadLogs, eraseLogs, listLogs, logDate, stopJob, tickLogs, useDataflash } from './vehicle-logs.ts'
import { browseLog, showInFolder, viewLog } from './open.tsx'

const none: ReadonlySet<number> = new Set()
const tones = { info: 't2', done: 'gn', warning: 'yl', error: 'rd' }
const toolEntries = (): MenuEntry[] => appWindows.filter((w) => w.tool?.group === 'Logs').map((w) => ({ label: w.title, onSelect: () => showWindow(w.id) }))

export default function DataflashLogs() {
  const vehicle = useSelectedKey()
  const armed = useField('armed', false)
  const { lists, job, status, lastFile } = useDataflash()
  const [at, setAt] = useState<number>()
  const list = vehicle === undefined ? undefined : lists[vehicle]
  const logs = list?.logs ?? [], ticked = list?.ticked ?? none
  const idle = !job
  const tick = (l: VehicleLog) => vehicle !== undefined && tickLogs(vehicle, [l.id], !ticked.has(l.id))
  const stateOf = (l: VehicleLog) => {
    if (job?.kind === 'download' && job.vehicle === vehicle && job.log === l.id) return <span className="cy">{Math.floor(job.logPercent ?? 0)}%</span>
    const path = list?.saved.get(l.id)
    if (path) return <LinkButton className="gn" onClick={(e) => {
      e.stopPropagation()
      browseLog(path)
    }}>Saved</LinkButton>
    return l.partial ? <span className="yl" data-tip="Some of it is here already: the download goes on from there">Started</span> : null
  }
  const columns: Column<VehicleLog>[] = [
    { id: 'tick', header: <Checkbox label="Tick every log" checked={logs.length > 0 && ticked.size === logs.length} disabled={!idle || logs.length === 0} onChange={(on) => vehicle !== undefined && tickLogs(vehicle, logs.map((l) => l.id), on)} />, width: 30, render: (l) => <Checkbox label={`Log ${l.id}`} checked={ticked.has(l.id)} disabled={!idle} onChange={() => tick(l)} /> },
    { id: 'id', header: 'Log', width: 48, render: (l) => <span className="n">{l.id}</span>, sort: (l) => l.id },
    { id: 'date', header: 'Date', width: 124, grow: true, render: (l) => <span className={cx('n s12', l.time === null && 't3')}>{logDate(l.time)}</span>, sort: (l) => l.time ?? undefined },
    { id: 'size', header: 'Size', width: 70, align: 'right', render: (l) => <span className="n t2">{sizeText(l.size)}</span>, sort: (l) => l.size },
    { id: 'state', header: '', width: 60, align: 'right', render: stateOf },
  ]
  const folder = async () => {
    if (lastFile) return showInFolder(lastFile)
    try {
      showInFolder((await desktop.call('app.info', {})).logDir)
    } catch (e) {
      await showError('Open Log Folder', e)
    }
  }
  const hint = vehicle === undefined ? 'Connect to the vehicle, then press Refresh to list its logs.' : armed ? 'Disarm the vehicle to list its logs.' : 'Press Refresh to list the logs on the vehicle.'
  return (
    <div className="col grow g6 dfl">
      <div className="fx g6 wrap">
        <Button size="small" disabled={!idle} tip="Get the list of logs on the vehicle" onClick={() => void listLogs()}>Refresh</Button>
        <Button size="small" variant="primary" disabled={!idle || ticked.size === 0} count={ticked.size || undefined} tip="Download the logs ticked in the list" onClick={() => void downloadLogs(logs.filter((l) => ticked.has(l.id)))}>Download</Button>
        <Button size="small" disabled={!idle || logs.length === 0} tip="Download every log on the vehicle" onClick={() => void downloadLogs(logs)}>Download All</Button>
        <Button size="small" variant="danger-text" disabled={!idle} tip="Erase every log on the vehicle. This can't be undone." onClick={() => void eraseLogs()}>Erase All Logs</Button>
        <span className="grow" />
        <Button size="small" tip="Open a log of this computer in the log browser" onClick={() => void viewLog()}>View Log</Button>
        <IconButton icon="folder" filled label="Open Log Folder" onClick={() => void folder()} />
        <MenuButton className="btn sm" label="The log index, and converting, analyzing and geotagging with logs" entries={toolEntries}>Tools</MenuButton>
      </div>
      <div className="col grow">
        <VirtualTable label="Logs on the vehicle" rows={logs} columns={columns} rowKey={(l) => l.id} rowHeight={32} selected={at} onSelect={(l) => {
          setAt(l.id)
          tick(l)
        }} onActivate={(l) => {
          const path = list?.saved.get(l.id)
          if (path) browseLog(path)
        }} empty={<EmptyState icon="folder" title={job?.kind === 'list' ? 'Getting the list of logs' : 'No logs listed'}>{job?.kind === 'list' ? 'The vehicle answers with one log at a time.' : hint}</EmptyState>} />
      </div>
      {job && job.kind !== 'list' ? (
        <div className="tile col g6">
          <div className="fx g8"><span className="s12 t2 grow" role="status">{status?.text}</span><LinkButton className="s12" disabled={job.stopping} onClick={stopJob}>{job.kind === 'stream' ? 'Stop' : 'Cancel'}</LinkButton></div>
          <ProgressBar value={job.percent} label={job.kind === 'stream' ? 'Streaming the log' : 'Downloading'} />
        </div>
      ) : status && <div className={cx('s12', tones[status.tone])} role="status">{status.text}</div>}
    </div>
  )
}
