/** The Tools that read map files: TP's Import Map Tiles and Custom GDAL Imagery. */
import { Button, confirm, Dialog, Labeled, NumberField, showError, showMessage } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { reloadMap } from '../../map/area.ts'
import { refreshProviders } from '../../map/MapView.tsx'
import { desktop, readSetting, services, useSetting, writeSetting } from '../../stores/index.ts'
import { withProgress } from './progress.tsx'
import { plural } from './text.ts'

/** Copies a folder of {zoom}/{y}/{x} pictures into the Custom map and shows it. TP FlightPlanner.BUT_InjectCustomMap_Click */
export async function importMapTiles(): Promise<void> {
  try {
    const folder = await desktop.call('file.choosePath', { title: 'Choose a folder of map tiles (zoom/y/x.jpg)', filters: [], directory: true })
    if (!folder) return
    const r = await withProgress('Import Map Tiles', (w) => services.call('tiles.importFolder', { folder }, w))
    if (!r.added) return await showMessage('Import Map Tiles', 'No map tiles were found in this folder.\n\nThe pictures have to be .jpg, .jpeg or .png files in folders by zoom and row: zoom/y/x.jpg')
    reloadMap()
    const what = `${plural(r.added, 'tile')} copied, zoom ${r.zooms.map((z) => z.zoom).join(', ')}.`
    if (readSetting('MapType', '') === 'Custom') await showMessage('Import Map Tiles', what)
    else if (await confirm({ title: 'Import Map Tiles', text: `${what}\n\nThey are the Custom map. Show it now?`, action: 'Show It', cancel: 'Not Now' })) writeSetting('MapType', 'Custom')
  } catch (e) {
    await showError('Import Map Tiles', e)
  }
}

/** Takes a folder of GeoTIFF files as the GDAL Custom map and as terrain. False when it was cancelled. TP temp.cs but_gdal_Click */
export async function chooseImagery(): Promise<boolean> {
  const before = readSetting('GDALImageDir', '')
  const folder = await desktop.call('file.choosePath', { title: 'Choose a folder of GeoTIFF files', filters: [], directory: true, ...(before && { folder: before }) })
  if (!folder) return false
  writeSetting('GDALImageDir', folder)
  await refreshProviders((list) => list.find((p) => p.id === 'GDAL Custom')?.configured === true)
  return scan()
}
async function scan(): Promise<boolean> {
  const { files, skipped } = await withProgress('Scanning images', (w) => services.call('elevation.scan', {}, w))
  const pictures = files.filter((f) => f.kind === 'imagery').length
  const left = skipped.slice(0, 10).map((s) => `    ${s.path.split(/[\\/]/).pop() ?? s.path}: ${s.why}`)
  await showMessage('Custom GDAL Imagery', [
    files.length ? `${plural(pictures, 'picture')} for the map, and ${plural(files.length - pictures, 'file')} of terrain heights.` : 'No GeoTIFF files that can be used were found.',
    ...(left.length ? ['', `${plural(skipped.length, 'file')} can’t be used:`, ...left, ...(skipped.length > left.length ? [`    …and ${skipped.length - left.length} more`] : [])] : []),
  ].join('\n'))
  reloadMap()
  return pictures > 0
}

export const openImagery = (): Promise<void> => ask<void>((done) => <Imagery onClose={() => done()} />)
function Imagery({ onClose }: { onClose(): void }) {
  const [folder] = useSetting('GDALImageDir', '')
  const [opacity, setOpacity] = useSetting('gdal_opacity', 1)
  const [type, setType] = useSetting('MapType', '')
  const tell = (e: unknown) => void showError('Custom GDAL Imagery', e)
  return (
    <Dialog title="Custom GDAL Imagery" width={520} onClose={onClose} footer={<>
      <Button variant="primary" onClick={() => void chooseImagery().catch(tell)}>Choose Folder…</Button>
      <Button disabled={!folder} onClick={() => void scan().catch(tell)}>Scan Again</Button>
      <Button disabled={!folder} onClick={() => {
        writeSetting('GDALImageDir', null)
        if (type === 'GDAL Custom') setType('')
        refreshProviders((list) => list.find((p) => p.id === 'GDAL Custom')?.configured === false).then(reloadMap).catch(tell)
      }}>Remove</Button>
    </>}>
      <p className="t2">GeoTIFF pictures in a folder are shown as the map “GDAL Custom”, over Google’s imagery. GeoTIFF and DTED files with heights are used as terrain.</p>
      <Labeled label="Folder"><span className="el sel-text">{folder || 'None chosen'}</span></Labeled>
      <Labeled label="Opacity (0 to 1)"><NumberField value={opacity} min={0} max={1} step={0.1} decimals={2} width={110} aria-label="Opacity" onChange={(v) => {
        setOpacity(v)
        // after the services have it
        setTimeout(reloadMap, 300)
      }} /></Labeled>
      {folder && type !== 'GDAL Custom' && <div><Button size="small" onClick={() => setType('GDAL Custom')}>Show This Map</Button></div>}
    </Dialog>
  )
}
