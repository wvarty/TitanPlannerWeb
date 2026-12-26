/** TP Controls/FirmwareSelectionForm.cs: "Select Firmware". */
import type { FirmwareChoice } from '@tgcs/core/api/services-firmware.ts'
import type { Facet, FirmwareInfo, Selection } from '@tgcs/core/firmware/manifest.ts'
import { useEffect, useState } from 'react'
import { Button, Combobox, Dialog, VirtualTable } from '../../../components/index.ts'
import { ask } from '../../../components/dialogs.tsx'
import { services } from '../../../stores/index.ts'

const names: [Facet, string][] = [['platform', 'Platform'], ['mavType', 'Vehicle Type'], ['release', 'Release Type'], ['version', 'Version'], ['format', 'Format'], ['boardId', 'Board ID'], ['usbId', 'USB ID'], ['bootloader', 'Bootloader']]
const ROWS = 100
export interface PickerOptions {
  /** only for these board types */
  boardIds?: number[] | undefined
  /** what is chosen to begin with */
  selection?: Selection
}
export const pickFirmware = (o: PickerOptions = {}): Promise<FirmwareInfo | null> => ask<FirmwareInfo | null>((done) => <Picker {...o} onAnswer={done} />)

const column = (id: string, header: string, width: number, render: (f: FirmwareInfo) => string) => ({ id, header, width, render, sort: render })
const fileOf = (f: FirmwareInfo) => f.url.split('/').at(-1) ?? ''

function Picker({ boardIds, selection: first = {}, onAnswer }: PickerOptions & { onAnswer: (f: FirmwareInfo | null) => void }) {
  const [selection, setSelection] = useState<Selection>(first)
  const [choice, setChoice] = useState<FirmwareChoice>()
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let on = true
    services.call('firmware.choose', { selection, ...(boardIds && { boardIds }) }).then((c) => {
      if (!on) return
      setChoice(c)
      setError(undefined)
      // the only one left is the one meant
      setUrl((u) => (c.firmware.length === 1 ? c.firmware[0]!.url : c.firmware.some((f) => f.url === u) ? u : undefined))
    }, (e: unknown) => on && setError(e instanceof Error ? e.message : String(e)))
    return () => void (on = false)
  }, [selection, boardIds])
  // for a known board only what there is a choice in
  const shown = names.filter(([f]) => !boardIds || f === 'platform' || (['mavType', 'release', 'version'].includes(f) && ((choice?.options[f].length ?? 0) > 1 || selection[f])))
  const picked = choice?.firmware.find((f) => f.url === url)
  const text = error ?? (!choice ? 'Loading…' : choice.total === 0 ? 'No firmware matches the current filters' : choice.total > ROWS ? `Too many matches (${choice.total.toLocaleString('en-US')}) - apply more filters`
    : picked ? fileOf(picked) : 'Please pick a file to download and upload (.apj)')
  return (
    <Dialog
      title="Select Firmware" width={860} onClose={() => onAnswer(null)}
      subtitle={boardIds ? 'More than one firmware matches this board. Use the filters to narrow it down to the one you want.' : 'Every build ArduPilot has, for every board.'}
      footer={<><Button variant="primary" disabled={!picked} onClick={() => picked && onAnswer(picked)}>Upload Firmware</Button><Button onClick={() => onAnswer(null)}>Cancel</Button><span className="t2 s12 el" aria-live="polite">{text}</span></>}
    >
      <div className="fwfilters">
        {shown.map(([f, name]) => (
          <label key={f} className="col g4"><span className="cap">{name}</span>
            <Combobox label={name} value={selection[f] ?? ''} options={[{ value: '', label: 'Any' }, ...(choice?.options[f] ?? []).map((v) => ({ value: v, label: v }))]} onChange={(v) => setSelection((s) => ({ ...s, [f]: v || undefined }))} />
          </label>
        ))}
      </div>
      <div className="col" style={{ height: 320 }}>
        <VirtualTable
          label="Firmware" rows={choice?.firmware ?? []} rowKey={(f) => f.url} selected={url} onSelect={(f) => setUrl(f.url)} onActivate={onAnswer}
          columns={[column('platform', 'Platform', 190, (f) => f.platform), column('type', 'Vehicle Type', 140, (f) => f.mavType), column('release', 'Release Type', 130, (f) => f.release),
            column('version', 'Version', 80, (f) => f.version), column('format', 'Format', 70, (f) => f.format), { ...column('file', 'File', 160, fileOf), grow: true }]}
        />
      </div>
    </Dialog>
  )
}
