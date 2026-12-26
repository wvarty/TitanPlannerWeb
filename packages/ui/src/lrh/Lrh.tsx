import './lrh.css'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { maxAirspeed, minAirspeed, parsePps, type Pps } from '@tgcs/core/lrh/pps.ts'
import { Button, showMessage, Tabs } from '../components/index.ts'
import { desktop, readSetting, writeSetting } from '../stores/index.ts'
import { Bingo, useMargin } from './Bingo.tsx'
import { Compare } from './Compare.tsx'
import { Live } from './Live.tsx'
import { useLive } from './flight.ts'

const useExport = create<{ pps: Pps | undefined; file: string; asked: boolean }>(() => ({ pps: undefined, file: '', asked: false }))
/** The text is kept with the settings: the app reads a file only when somebody has picked it, so TP's path alone would not bring it back. */
interface Kept { path: string; name: string; text: string }
function remembered(): Kept | undefined {
  try {
    const o: unknown = JSON.parse(readSetting('lrh_pps_export', ''))
    return typeof o === 'object' && o !== null && 'text' in o && 'name' in o ? (o as Kept) : undefined
  } catch {
    return undefined
  }
}
async function load(): Promise<void> {
  const file = await desktop.call('file.open', { title: 'Load PPS', filters: [{ name: 'PPS export', extensions: ['csv'] }, { name: 'All files', extensions: ['*'] }] })
  if (!file) return
  try {
    useExport.setState({ pps: parsePps(file.text, file.name.replace(/\.[^.]+$/, '')), file: file.name })
    writeSetting('lrh_pps_file', file.path)
    writeSetting('lrh_pps_export', JSON.stringify({ path: file.path, name: file.name, text: file.text } satisfies Kept))
  } catch (e) {
    await showMessage('LRH Dashboard', `Could not load ${file.name}: ${e instanceof Error ? e.message : String(e)}`)
  }
}
function clear(): void {
  useExport.setState({ pps: undefined, file: '' })
  writeSetting('lrh_pps_file', '')
  writeSetting('lrh_pps_export', '')
}
type Page = 'live' | 'bingo' | 'pps'
const tabs: readonly { id: Page; label: string }[] = [{ id: 'live', label: 'Live' }, { id: 'bingo', label: 'Bingo' }, { id: 'pps', label: 'PPS' }]

/** Long Range Hooligans Dashboard: is there enough left to get home? TP Controls/LRHDashboard.cs. */
export default function Lrh() {
  const { pps, file } = useExport()
  const [tab, setTab] = useState<Page>('live')
  const live = useLive(pps)
  const [margin] = useMargin()
  useEffect(() => {
    if (useExport.getState().asked) return
    const kept = remembered()
    useExport.setState({ asked: true })
    if (!kept) return
    try {
      useExport.setState({ pps: parsePps(kept.text, kept.name.replace(/\.[^.]+$/, '')), file: kept.name })
    } catch {
      clear()
    }
  }, [])
  return (
    <div className="lrh">
      <div className="lrh-top">
        <Tabs<Page> tabs={tabs} value={tab} onChange={setTab} label="LRH Dashboard" />
        <span className="grow" />
        <span className="s12 t2">{pps ? `PPS: ${file} · ${Number.isFinite(pps.usableWh) ? `${pps.usableWh.toFixed(0)} Wh` : 'battery energy not given'} · ${minAirspeed(pps).toFixed(0)} to ${maxAirspeed(pps).toFixed(0)} m/s` : 'No PPS export loaded: load one for the Bingo and PPS tabs'}</span>
        <Button size="small" onClick={() => void load()}>Load PPS</Button>
        {pps && <Button size="small" variant="ghost" onClick={clear}>Clear PPS</Button>}
      </div>
      <div role="tabpanel" aria-label={tabs.find((t) => t.id === tab)!.label}>
        {tab === 'live' ? <Live live={live} mo={margin === 0} /> : tab === 'bingo' ? <Bingo pps={pps} live={live} /> : <Compare pps={pps} live={live} />}
      </div>
    </div>
  )
}
