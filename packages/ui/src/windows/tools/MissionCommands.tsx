import { useState } from 'react'
import { Button, EmptyState, Field, IconButton, prompt, showMessage } from '../../components/index.ts'
import { readSetting, writeSetting } from '../../stores/index.ts'
import { closeWindow } from '../WindowHost.tsx'
import { known, newCommand, readCommands, writeCommands, type ExtraCommand } from './mission-commands.ts'

/** Commands the PLAN screen offers beside its own, and what their parameters are called there. TP Controls/MavCommandSelection.cs. */
export default function MissionCommands() {
  const [list, setList] = useState<ExtraCommand[]>(() => readCommands(readSetting('PlannerExtraCommand', ''), readSetting('PlannerExtraCommandIDs', '')))
  const add = async () => {
    const isId = (t: string) => /^\d+$/.test(t) && Number(t) <= 65535
    const text = await prompt({ title: 'Add a Command', label: "The command's ID, such as 183", action: 'Add', check: (t) => (isId(t) ? undefined : "A command's ID is a number from 0 to 65535.") })
    if (text === null) return
    const id = Number(text)
    const there = list.find((c) => c.id === id)
    if (there) return showMessage('Add a Command', `${there.name} is in the list already.`)
    const name = known(id) ?? (await prompt({ title: 'Add a Command', label: 'MAVLink has none of this ID. What is it called?', value: 'NEW_COMMAND', action: 'Add', check: (t) => (t.trim() === '' ? 'It needs a name.' : list.some((c) => c.name === t.trim()) ? `${t.trim()} is in the list already.` : undefined) }))?.trim()
    if (name) setList((l) => [...l, newCommand(id, name)])
  }
  const save = () => {
    const { commands, ids } = writeCommands(list)
    writeSetting('PlannerExtraCommand', commands)
    writeSetting('PlannerExtraCommandIDs', ids)
    closeWindow('mission-commands')
  }
  return (
    <div className="col g12">
      <p className="s12 t2">The PLAN screen offers these beside its own commands. A parameter with no name can't be edited there.</p>
      {list.length === 0 ? <EmptyState title="None added yet" /> : (
        <div style={{ overflow: 'auto', maxHeight: 420 }}>
          <table style={{ width: '100%' }}>
            <thead><tr className="cap">{['ID', 'Command', 'Param 1', 'Param 2', 'Param 3', 'Param 4', 'Param 5', 'Param 6', 'Param 7', ''].map((h, i) => <th key={i} style={{ textAlign: 'left' }}>{h}</th>)}</tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id}>
                  <td className="n">{c.id}</td>
                  <td className="b" style={{ overflowWrap: 'anywhere' }}>{c.name}</td>
                  {c.params.map((p, i) => <td key={i}><Field small width={78} aria-label={`${c.name} param ${i + 1}`} value={p} onChange={(text) => setList((l) => l.map((o) => (o.id === c.id ? { ...o, params: o.params.with(i, text) } : o)))} /></td>)}
                  <td><IconButton icon="trash" label={`Remove ${c.name}`} onClick={() => setList((l) => l.filter((o) => o.id !== c.id))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="fx g8"><Button variant="primary" onClick={save}>Save</Button><Button onClick={() => void add()}>Add a command</Button></div>
    </div>
  )
}
