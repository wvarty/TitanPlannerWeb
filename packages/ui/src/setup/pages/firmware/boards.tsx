/** Which board: named before anything is done to it. */
import type { DfuBoard, UsbBoard } from '@tpn/core/api/services-firmware.ts'
import { useState } from 'react'
import { Button, Dialog } from '../../../components/index.ts'
import { ask } from '../../../components/dialogs.tsx'
import { services } from '../../../stores/index.ts'
import { useSeen } from './job.ts'

export interface Target { port: string; name: string; boardIds: number[]; platform?: string | undefined }
export const portName = (path: string): string => path.replace(/^\/dev\/(cu\.|tty\.)?/, '')

function Which({ choices, onAnswer }: { choices: { id: string; name: string; sub: string }[]; onAnswer: (id: string | null) => void }) {
  const [id, setId] = useState(choices[0]!.id)
  return (
    <Dialog title="Which board?" onClose={() => onAnswer(null)} width={440} footer={<><Button variant="primary" onClick={() => onAnswer(id)}>Use this board</Button><Button onClick={() => onAnswer(null)}>Cancel</Button></>}>
      <div className="col g4" role="radiogroup" aria-label="Boards">
        {choices.map((c) => <label key={c.id} className="fwpick"><input type="radio" name="board" checked={c.id === id} onChange={() => setId(c.id)} /><span className="b">{c.name}</span><span className="t2 s12">{c.sub}</span></label>)}
      </div>
    </Dialog>
  )
}
async function pick<T extends { id: string; name: string; sub: string }>(choices: T[]): Promise<T | undefined> {
  if (choices.length < 2) return choices[0]
  const id = await ask<string | null>((done) => <Which choices={choices} onAnswer={done} />)
  return choices.find((c) => c.id === id)
}

/** Every flight controller on USB; what a bootloader said of itself counts for more than its USB ids. */
async function targets(): Promise<Target[]> {
  const { ports } = await services.call('firmware.boards', {})
  const { boards } = useSeen.getState()
  return ports.filter((p) => p.known || p.boardIds.length > 0).map((p: UsbBoard) => {
    const seen = boards.find((b) => b.path === p.path)
    return { port: p.path, name: p.name, boardIds: seen ? [seen.info.boardId] : p.boardIds, platform: p.platform }
  })
}
/** 'none' when there isn't one; undefined when the user wouldn't say which. */
export async function chooseBoard(fits: (t: Target) => boolean = () => true): Promise<Target | 'none' | undefined> {
  const all = (await targets()).filter(fits)
  if (all.length === 0) return 'none'
  return pick(all.map((t) => ({ ...t, id: t.port, sub: portName(t.port) })))
}
export async function chooseDfu(): Promise<DfuBoard | 'none' | undefined> {
  const { dfu } = await services.call('firmware.boards', {})
  return dfu.length === 0 ? 'none' : pick(dfu.map((d) => ({ ...d, sub: d.id })))
}
