/** SETUP, Install Firmware. TP ConfigFirmwareManifest.cs; while connected, ConfigFirmwareDisabled.cs. */
import './firmware.css'
import type { FirmwareFile, FirmwareList, FirmwareSource, InstallProgress, InstallStep } from '@tpn/core/api/services-firmware.ts'
import type { FirmwareInfo, Release } from '@tpn/core/firmware/manifest.ts'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, confirm, cx, Icon, ProgressBar, Segmented, showError } from '../../../components/index.ts'
import { AllowPort } from '../../../connection/AllowPort.tsx'
import { inBrowser } from '../../../stores/browser.ts'
import { desktop, link, services, useLinks, useSelectedVehicle } from '../../../stores/index.ts'
import { SetupPage } from '../mandatory/parts.tsx'
import { updateBootloader, updateBootloaderOnUsb } from './bootloader.ts'
import { chooseBoard, chooseDfu, portName, type Target } from './boards.tsx'
import { run, running, setPageOpen, useJob, useSeen, watchBoards, type Job } from './job.ts'
import { pickFirmware } from './Picker.tsx'
import { vehicleKinds, type VehicleKind } from './vehicles.tsx'

const releases: Record<Release, string> = { OFFICIAL: 'Official', BETA: 'Beta', DEV: 'Dev' }
const size = (n: number) => (n >= 1e6 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.round(n / 1024)} KB`)
const NO_PORT = 'Failed to detect port to upload to (Unknown VID/PID or Board String)\nPlease try Disconnect/Reconnect and upload while on this screen'
const nameOf = (t: Target) => `${t.name} on ${portName(t.port)}`

/** Through the bootloader. Asks once more when the board has this firmware already. */
async function install(source: FirmwareSource, what: string, board: Target | undefined): Promise<void> {
  const go = (same: boolean) => run(board ? nameOf(board) : 'The next board that is plugged in', what,
    (signal, onProgress) => services.call('firmware.install', { source, same, ...(board && { port: board.port }) }, { signal, onProgress }),
    (r) => (r.result === 'same' ? 'No need to upload. already on the board' : 'Upload Done'))
  if ((await go(false))?.result === 'same' && await confirm({ title: 'Install Firmware', text: 'The board already has the same firmware version.\nUpload anyway?', action: 'Upload anyway', cancel: "Don't upload" })) await go(true)
}
async function installDfu(source: FirmwareSource, name: string): Promise<void> {
  const board = await chooseDfu()
  if (board === 'none') return showError('Install Firmware', 'This file goes onto a board in DFU mode, and there is none. Hold the board\'s boot button while you plug it in, or use DFU Mode in Tools.')
  if (!board) return
  const bin = /\.bin$/i.test(name) ? '\nFlashing image to 0x08000000' : ''
  if (await confirm({ title: 'Install Firmware', text: `Do you want to upload ${name} to ${board.name} via DFU?${bin}`, action: 'Upload' }))
    await run(board.name, name, (signal, onProgress) => services.call('firmware.installDfu', { source, device: board.id }, { signal, onProgress }), () => 'Upload Done')
}

async function installTile(kind: VehicleKind, release: Release, version: string): Promise<void> {
  const board = await chooseBoard((t) => t.boardIds.length > 0)
  if (board === 'none') return showError('Install Firmware', NO_PORT)
  if (!board) return
  const selection = { mavType: kind.type, release }
  const found = await services.call('firmware.choose', { selection, boardIds: board.boardIds })
  if (found.total === 0) return showError('Install Firmware', 'No firmware available for this board!')
  const fw = found.total === 1 ? found.firmware[0]! : await pickFirmware({ boardIds: board.boardIds, selection: { ...selection, ...(board.platform && found.options.platform.includes(board.platform) && { platform: board.platform }) } })
  if (!fw) return
  const what = `${kind.title} ${fw.version || version} ${releases[release]}`
  if (await confirm({ title: 'Install Firmware', text: `Are you sure you want to upload ${what} to ${nameOf(board)}?\nIt is the build for ${fw.platform}.`, action: 'Upload' })) await install({ url: fw.url }, what, board)
}
/** To a board of the user's choice, or, when none is there, the next one that is plugged in. */
async function installAny(source: FirmwareSource, name: string, about: string): Promise<void> {
  const board = await chooseBoard()
  if (!board) return
  const to = board === 'none' ? 'the next board you plug in' : nameOf(board)
  if (await confirm({ title: 'Install Firmware', text: `Are you sure you want to upload ${name} to ${to}?${about}`, action: 'Upload' })) await install(source, name, board === 'none' ? undefined : board)
}
async function allFirmware(): Promise<void> {
  const fw: FirmwareInfo | null = await pickFirmware()
  if (!fw) return
  const name = fw.url.split('/').at(-1)!
  if (['hex', 'bin'].includes(fw.format)) return installDfu({ url: fw.url }, name)
  return installAny({ url: fw.url }, `${fw.platform} ${fw.mavType} ${fw.version} ${fw.release}`, fw.boardId ? `\nIt is for board type ${fw.boardId}.` : '')
}
async function loadFile(): Promise<void> {
  const path = await desktop.call('file.choosePath', {
    title: 'Firmware file', directory: false,
    filters: [{ name: 'Firmware', extensions: ['hex', 'px4', 'vrx', 'apj'] }, { name: 'DFU', extensions: ['hex', 'bin', 'dfu'] }, { name: 'All files', extensions: ['*'] }],
  })
  if (!path) return
  const file: FirmwareFile = await services.call('firmware.inspect', { path })
  if (file.kind === 'dfu') return installDfu({ path }, file.name)
  return installAny({ path }, file.name, `\nIt is for ${file.summary ? `${file.summary}, ` : ''}board type ${file.boardId}, ${size(file.size)}${file.signed ? ', signed' : ''}.`)
}
async function forceBootloader(): Promise<void> {
  const board = await chooseBoard()
  if (board === 'none') return showError('Force bootloader', 'Failed to connect and send the reboot command. Plug the board in first.')
  if (board) await run(nameOf(board), 'Force bootloader', (signal, onProgress) => services.call('firmware.toBootloader', { port: board.port }, { signal, onProgress }),
    (b) => (b ? `The bootloader answers: board type ${b.boardId}. ` : 'The board was told to restart. ') + 'Please ignore the unplug and plug back in when uploading flight firmware.')
}

const order: readonly (readonly [string, InstallStep])[] = [['Board found', 'look'], ['Erased', 'erase'], ['Written', 'write'], ['Verified', 'verify']]
const doing: Partial<Record<InstallStep, string>> = { look: 'Looking for the board', erase: 'Erasing', write: 'Writing', verify: 'Verifying' }
function JobCard({ job }: { job: Job }) {
  const last = job.progress.at(-1)
  const install = job.progress.filter((p): p is InstallProgress => 'step' in p)
  const board = install.findLast((p) => p.board)?.board
  const at = install.length ? order.findIndex(([, s]) => s === install.at(-1)!.step) : -1
  return (
    <section className="fwjob" aria-label="Upload">
      <div className="fx g12 wrap">
        <span className="b s14">{job.board}</span>
        {board && <span className="t2 s12">{`${board.chip ? `${board.chip}, ` : ''}bootloader ${board.revision}, board type ${board.boardId}, ${size(board.flashSize)} flash`}</span>}
        {install.length > 0 && <div className="fwsteps">
          {order.map(([done, step], i) => {
            const state = (job.state === 'done' && (at >= 3 || i === 0)) || i < at ? 'done' : i === at && job.state === 'running' ? 'now' : ''
            return <span key={step} className={state}>{state === 'done' ? <Icon name="check" size={14} /> : <i />}{state === 'now' ? `${doing[step]}${last && last.percent >= 0 ? ` ${Math.floor(last.percent)}%` : ''}` : done}</span>
          })}
        </div>}
        {job.cancel && <Button size="small" onClick={job.cancel}>Cancel</Button>}
        {job.state !== 'running' && <Button size="small" style={install.length ? undefined : { marginLeft: 'auto' }} onClick={() => useJob.setState({ job: undefined })}>Close</Button>}
      </div>
      <ProgressBar large label="Upload" value={job.state === 'running' ? last?.percent ?? -1 : job.state === 'done' ? 100 : last && last.percent >= 0 ? last.percent : 0} tone={job.state === 'failed' ? 'bad' : job.state === 'done' ? 'good' : undefined} />
      <div className={cx('s12', job.state === 'failed' ? 'rd' : 't2')} role="status" style={{ whiteSpace: 'pre-line' }}>{`${job.what}. ${job.state === 'running' ? last?.text ?? '' : job.result ?? ''}`}</div>
      {job.state === 'running' && !job.cancel && install.length > 0 && <div className="s12 yl">Leave the board plugged in: it has no firmware until this is done.</div>}
    </section>
  )
}
function Way({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <section><h3 className="h3">{title}</h3><p>{text}</p><div className="fx g6 wrap">{children}</div></section>
}

function Connected() {
  const vehicle = useSelectedVehicle()!
  const job = useJob((s) => s.job)
  return (
    <SetupPage title="Install Firmware">
      <div className="fwways">
        <Way title="Connected" text="You cannot load new firmware while connected via MAVLink. Please press the Disconnect button at top right to end the current MAVLink session and enable the firmware loading screen.">
          <Button onClick={() => void link.call('link.disconnect', { linkId: vehicle.linkId }).catch((e) => showError('Disconnect', e))}>Disconnect</Button>
        </Way>
        <Way title="Bootloader" text="Update the bootloader on your hardware to the newest available. It takes up to 5 minutes, and a board that is unplugged while it does may not start again.">
          <Button variant="danger-text" disabled={job?.state === 'running'} onClick={() => void updateBootloader({ key: vehicle.key, name: 'the connected vehicle' })}>Bootloader Update</Button>
        </Way>
      </div>
      {job && <JobCard job={job} />}
    </SetupPage>
  )
}

export default function Firmware() {
  const vehicle = useSelectedVehicle()
  const open = useLinks((s) => vehicle !== undefined && s.links[vehicle.linkId]?.state === 'open')
  return open ? <Connected /> : <Install />
}
function Install() {
  const [release, setRelease] = useState<Release>('OFFICIAL')
  const [list, setList] = useState<FirmwareList>()
  const [problem, setProblem] = useState<string>()
  const [tile, setTile] = useState<string>()
  const job = useJob((s) => s.job)
  const seen = useSeen((s) => s.boards.at(-1))
  useEffect(() => {
    let on = true
    setPageOpen(true)
    services.call('firmware.list', {}).then((l) => on && setList(l), (e: unknown) => on && setProblem(e instanceof Error ? e.message : String(e)))
    const stop = watchBoards()
    return () => {
      on = false
      stop()
      setPageOpen(false)
      // the next time it starts with the released ones
      setRelease('OFFICIAL')
    }
  }, [])
  const busy = job?.state === 'running'
  const start = (work: () => Promise<void>, title = 'Install Firmware') => {
    if (!running()) void work().catch((e) => showError(title, e)).finally(() => setTile(undefined))
  }
  const note = (type: string) => {
    const v = list?.versions[release][type]
    return v ? `V${v} ${releases[release]}` : list ? (release === 'BETA' ? 'No beta version' : 'Not available') : problem ? 'Not available' : 'Loading...'
  }
  return (
    <SetupPage title="Install Firmware" actions={<Segmented label="Release" look="panel" style={{ marginLeft: 'auto' }} value={release} onChange={setRelease}
      options={[{ value: 'OFFICIAL', label: 'Official' }, { value: 'BETA', label: 'Beta' }, { value: 'DEV', label: 'Dev', tip: 'List the development (latest) firmware' }]} />}>
      {release === 'DEV' && <div className="fx g8 s12 yl"><Icon name="warn" size={15} />Built from the newest code, before it has been tested for a release. Install at your own risk.</div>}
      {list?.old && <div className="fx g8 s12 yl"><Icon name="warn" size={15} />{`The list of firmware couldn't be downloaded now. This is the one from ${new Date(list.fetched).toLocaleDateString()}.`}</div>}
      <div className="fwtiles">
        {vehicleKinds.map((k) => (
          <button key={k.type} type="button" disabled={busy || !list?.versions[release][k.type]} aria-label={`${k.title}, ${note(k.type)}`} className={tile === k.type ? 'seld' : undefined}
            onClick={() => {
              setTile(k.type)
              start(() => installTile(k, release, list!.versions[release][k.type]!))
            }}>
            <svg viewBox="0 0 64 64" aria-hidden="true">{k.icon}</svg>
            <span className="col"><span className="b s14">{k.title}</span><span className="t2 s12">{k.text}</span><span className="n s12">{note(k.type)}</span></span>
          </button>
        ))}
      </div>
      {job ? <JobCard job={job} /> : (
        <div className="fwjob" role="status"><span className={problem ? 'yl' : 't2'}>{seen
          ? `Found a board on ${portName(seen.path)}: ${seen.info.chip || 'unknown processor'}, board type ${seen.info.boardId}, revision ${seen.info.boardRevision}, bootloader ${seen.info.revision}`
          : problem ?? 'Ready. A flight controller plugged in while this page is open shows here.'}</span></div>
      )}
      {inBrowser && (
        <div className="fx g6 wrap s12">
          <AllowPort /><AllowPort kind="dfu" />
          <span className="t2 grow">The browser shows only ports you have allowed for this site. A board in its bootloader can be another port: if the upload waits for the board, add that one too.</span>
        </div>
      )}
      <div className="col g8">
        <h2 className="cap">Other firmware</h2>
        <div className="fwways">
          <Way title="All firmware" text="Every build there is, by platform, vehicle type, release and version."><Button disabled={busy || !list} onClick={() => start(allFirmware)}>Browse</Button></Way>
          <Way title="Firmware file" text="An .apj, .px4, .hex, .bin or .dfu you built or downloaded yourself."><Button disabled={busy} onClick={() => start(loadFile)}>Load File</Button></Way>
          <Way title="Bootloader" text="Restart the board in its bootloader, or update the bootloader itself.">
            <Button disabled={busy} onClick={() => start(forceBootloader, 'Force bootloader')}>Force bootloader</Button>
            <Button variant="danger-text" disabled={busy} onClick={() => start(updateBootloaderOnUsb, 'Update bootloader')}>Update bootloader</Button>
          </Way>
        </div>
      </div>
    </SetupPage>
  )
}
