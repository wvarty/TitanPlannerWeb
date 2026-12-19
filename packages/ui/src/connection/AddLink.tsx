import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import type { TransportSpec } from '@tpn/core/api/link.ts'
import { Button, IconButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { showError } from '../components/dialogs.tsx'
import { Field } from '../components/Field.tsx'
import { MenuButton } from '../components/Menu.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Icon } from '../theme/Icon.tsx'
import { connect, useConnectOptions } from '../stores/connect.ts'
import { readSetting } from '../stores/settings.ts'
import { formatEndpoint, parseEndpoint } from './format.ts'
import { chooseBluetooth, findBluetooth, useBluetooth } from './radios.ts'

const names = { udp: 'UDP', tcp: 'TCP', udpcl: 'UDP client', ws: 'WebSocket', ble: 'Bluetooth' }
type Kind = keyof typeof names
export interface Entry { id: number; kind: Kind; text: string; /** not shown: it is among the links while it connects */ busy?: boolean }
/** The links added to the list and not connected yet. They are kept while the panel is closed, until they connect or are taken away. */
export const useEntries = create<{ list: Entry[] }>(() => ({ list: [] }))
let next = 1
/** the one just added, which gets the focus */
let added: number | undefined

const remove = (id: number) => useEntries.setState((s) => ({ list: s.list.filter((e) => e.id !== id) }))
const change = (id: number, c: Partial<Entry>) => useEntries.setState((s) => ({ list: s.list.map((e) => (e.id === id ? { ...e, ...c } : e)) }))
/** It starts from the last address of its kind: TCP 127.0.0.1:5760, UDP 127.0.0.1:14550 until there is one, as in TP. */
function lastOf(kind: Kind): string {
  switch (kind) {
    case 'udp': return String(readSetting('UDP_port', 14550))
    case 'tcp': return formatEndpoint(readSetting('TCP_host', '127.0.0.1'), readSetting('TCP_port', 5760))
    case 'udpcl': return formatEndpoint(readSetting('UDP_host', '127.0.0.1'), readSetting('UDP_port', 14550))
    case 'ws': return readSetting('WS_url', 'ws://')
    case 'ble': return ''
  }
}
function add(kind: Kind): void {
  if (kind === 'ble') {
    look() // at once: the browser wants it to come from the press
    if (useEntries.getState().list.some((e) => e.kind === 'ble')) return // there is one search
  }
  added = next++
  useEntries.setState((s) => ({ list: [...s.list, { id: added!, kind, text: lastOf(kind) }] }))
}
const look = () => void findBluetooth().catch((e: unknown) => showError('Bluetooth', e))

function specOf({ kind, text }: Entry): TransportSpec | undefined {
  const t = text.trim()
  if (kind === 'udp') return { kind, port: Number(t) }
  if (kind === 'ws') return /^wss?:\/\/[^\s/]+/i.test(t) ? { kind, url: t } : undefined
  if (kind === 'ble') return undefined
  const to = parseEndpoint(t, kind === 'tcp' ? 5760 : 14550)
  return to && { kind, ...to }
}

function EntryCard({ entry, children, onRemove }: { entry: Entry; children: ReactNode; onRemove(): void }) {
  const name = names[entry.kind]
  const box = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (added !== entry.id) return
    added = undefined
    box.current?.querySelector('input')?.focus()
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [entry.id])
  return (
    <Card ref={box} data-flip={`new ${entry.id}`} className="newlink" aria-label={`New ${name} link`}>
      <div className="fx g8"><Icon name={entry.kind === 'ble' ? 'bt' : 'net'} className="t2" /><span className="bb grow">{name}</span><IconButton icon="x" iconSize={14} label="Remove" onClick={onRemove} style={{ width: 24, height: 24, marginRight: -4 }} /></div>
      {children}
    </Card>
  )
}
function NetworkEntry({ entry }: { entry: Entry }) {
  const { id, kind, text } = entry
  const name = names[kind]
  const spec = specOf(entry)
  const go = async () => {
    if (!spec) return
    change(id, { busy: true })
    // one that failed or was called off comes back, to be put right or taken away
    if (await connect(spec, kind === 'ws' ? text.trim() : `${name} ${text.trim()}`, useConnectOptions.getState())) remove(id)
    else change(id, { busy: false })
  }
  return (
    <EntryCard entry={entry} onRemove={() => remove(id)}>
      <form className="fx g8" onSubmit={(e) => {
        e.preventDefault()
        void go()
      }}>
        {kind === 'udp' ? <NumberField onCard small aria-label="UDP port to listen on" start="Listen on" min={1} max={65535} value={Number(text)} onChange={(v) => change(id, { text: String(v) })} />
          : <Field
              onCard small className="num" aria-label={kind === 'ws' ? 'WebSocket address' : `${name} host and port`} value={text} onChange={(v) => change(id, { text: v })}
              error={spec || kind === 'ws' ? undefined : 'A host and a port, as in 127.0.0.1:5760'}
            />}
        <Button size="small" disabled={!spec} aria-label={`Connect by ${name}`} onClick={() => void go()}>Connect</Button>
      </form>
    </EntryCard>
  )
}
/** Radios with a Bluetooth LE serial service. The search goes on until one is chosen, or the card is taken away. */
function BluetoothEntry({ entry }: { entry: Entry }) {
  const { looking, found } = useBluetooth()
  const use = async (d: { id: string; name: string }) => {
    try {
      const id = await chooseBluetooth(d.id)
      if (id !== undefined && await connect({ kind: 'ble', id, label: `BLE ${d.name || id}` }, `BLE ${d.name || id}`, useConnectOptions.getState())) remove(entry.id)
    } catch (e) {
      await showError('Bluetooth', e)
    }
  }
  return (
    <EntryCard entry={entry} onRemove={() => {
      if (looking) void chooseBluetooth(null)
      remove(entry.id)
    }}>
      <div className="fx g8"><span className="s12 t2 el grow" role="status">{!looking ? 'Not looking' : found.length ? 'Choose a radio' : 'Looking for radios…'}</span>{!looking && <Button size="small" aria-label="Look for Bluetooth radios" onClick={look}>Look</Button>}</div>
      {looking && found.map((d) => (
        <div className="fx g8" key={d.id}>
          <div className="col grow" style={{ minWidth: 0 }}><span className="bb el">{d.name || 'Unnamed'}</span><span className="s12 t2 el">{d.id}</span></div>
          <Button size="small" aria-label={`Connect to ${d.name || d.id}`} onClick={() => void use(d)}>Connect</Button>
        </div>
      ))}
    </EntryCard>
  )
}

/** The links that are not found by themselves: each is added to the list and filled in there. Any number can be added, and open at once. */
export function AddedLinks({ list }: { list: readonly Entry[] }) {
  return (
    <>
      {list.filter((e) => !e.busy).map((e) => (e.kind === 'ble' ? <BluetoothEntry key={e.id} entry={e} /> : <NetworkEntry key={e.id} entry={e} />))}
      <MenuButton
        className="btn addlink"
        entries={[
          { label: names.udp, end: 'Listen on a port', onSelect: () => add('udp') },
          { label: names.tcp, end: 'Connect to a host', onSelect: () => add('tcp') },
          { label: names.udpcl, end: 'Send to a host', onSelect: () => add('udpcl') },
          { label: names.ws, end: 'Connect to an address', onSelect: () => add('ws') },
          { label: names.ble, end: 'Look for radios', onSelect: () => add('ble') },
        ]}
      ><Icon name="plus" />Add link</MenuButton>
    </>
  )
}
