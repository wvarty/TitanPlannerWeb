import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import type { TransportSpec } from '@tgcs/core/api/link.ts'
import { Button, IconButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { showError } from '../components/dialogs.tsx'
import { Field } from '../components/Field.tsx'
import { MenuButton } from '../components/Menu.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Icon } from '../theme/Icon.tsx'
import { can, inBrowser } from '../stores/browser.ts'
import { connect, useConnectOptions } from '../stores/connect.ts'
import { readSetting } from '../stores/settings.ts'
import { formatEndpoint, parseEndpoint } from './format.ts'
import { askBluetooth, chooseBluetooth, findBluetooth, useBluetooth } from './radios.ts'

const names = { udp: 'UDP', tcp: 'TCP', udpcl: 'UDP client', ws: 'WebSocket', ble: 'Bluetooth' }
type Kind = keyof typeof names
export interface Entry { id: number; kind: Kind; /** a host, or a WebSocket's address */ text: string; port: number; /** not shown: it is among the links while it connects */ busy?: boolean }
/** The links added to the list and not connected yet. They are kept while the panel is closed, until they connect or are taken away. */
export const useEntries = create<{ list: Entry[] }>(() => ({ list: [] }))
let next = 1
/** the one just added, which gets the focus */
let added: number | undefined

const remove = (id: number) => useEntries.setState((s) => ({ list: s.list.filter((e) => e.id !== id) }))
const change = (id: number, c: Partial<Entry>) => useEntries.setState((s) => ({ list: s.list.map((e) => (e.id === id ? { ...e, ...c } : e)) }))
/** It starts from the last address of its kind: TCP 127.0.0.1:5760, UDP 127.0.0.1:14550 until there is one, as in TP. */
function lastOf(kind: Kind): Pick<Entry, 'text' | 'port'> {
  switch (kind) {
    case 'udp': return { text: '', port: readSetting('UDP_port', 14550) }
    case 'tcp': return { text: readSetting('TCP_host', '127.0.0.1'), port: readSetting('TCP_port', 5760) }
    case 'udpcl': return { text: readSetting('UDP_host', '127.0.0.1'), port: readSetting('UDP_port', 14550) }
    case 'ws': return { text: readSetting('WS_url', 'ws://'), port: 0 }
    case 'ble': return { text: '', port: 0 }
  }
}
function add(kind: Kind): void {
  if (kind === 'ble') {
    look() // at once: the browser wants it to come from the press
    if (useEntries.getState().list.some((e) => e.kind === 'ble')) return // there is one search
  }
  added = next++
  useEntries.setState((s) => ({ list: [...s.list, { id: added!, kind, ...lastOf(kind) }] }))
}
/** A browser looks for them in a list of its own, over the page, so that there is no card for it here. */
async function askAndConnect(): Promise<void> {
  try {
    const radio = await askBluetooth()
    if (radio) await connect({ kind: 'ble', id: radio.id, label: radio.label }, radio.label, useConnectOptions.getState())
  } catch (e) {
    await showError('Bluetooth', e)
  }
}
const look = () => void findBluetooth().catch((e: unknown) => showError('Bluetooth', e))

function specOf({ kind, text, port }: Entry): TransportSpec | undefined {
  const t = text.trim()
  if (kind === 'ws') return /^wss?:\/\/[^\s/]+/i.test(t) ? { kind, url: t } : undefined
  if (kind === 'ble' || !Number.isInteger(port) || port < 1 || port > 65535) return undefined
  if (kind === 'udp') return { kind, port }
  // an IPv6 address with its brackets or without
  const host = t.replace(/^\[(.*)\]$/, '$1')
  return /^[^\s/[\]]+$/.test(host) ? { kind, host, port } : undefined
}
/** As TP names them in its port list: "TCP 127.0.0.1:5760", "UDP 14550". */
const labelOf = (e: Entry, spec: TransportSpec): string =>
  spec.kind === 'udp' ? `${names.udp} ${spec.port}` : spec.kind === 'tcp' || spec.kind === 'udpcl' ? `${names[e.kind]} ${formatEndpoint(spec.host, spec.port)}` : e.text.trim()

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
  const { id, kind, text, port } = entry
  const name = names[kind]
  const go = async () => {
    // as it is by now: a number is taken as its field is left, or with Enter
    const now = useEntries.getState().list.find((e) => e.id === id), spec = now && specOf(now)
    if (!now || !spec || now.busy) return
    change(id, { busy: true })
    // one that failed or was called off comes back, to be put right or taken away
    if (await connect(spec, labelOf(now, spec), useConnectOptions.getState())) remove(id)
    else change(id, { busy: false })
  }
  return (
    <EntryCard entry={entry} onRemove={() => remove(id)}>
      <form className="fx g8" onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) void go() }}>
        {kind === 'ws' ? <Field onCard small className="num" aria-label="WebSocket address" value={text} onChange={(v) => change(id, { text: v })} /> : <>
          {kind !== 'udp' && <Field
            onCard small className="num host" aria-label={`${name} host`} placeholder="Host" value={text} onChange={(v) => change(id, { text: v })}
            // an address copied with its port fills both
            onPaste={(e) => {
              const both = parseEndpoint(e.clipboardData.getData('text'), NaN)
              if (!both) return
              e.preventDefault()
              change(id, both.host === text ? { port: both.port } : { text: both.host, port: both.port })
            }}
          />}
          <NumberField onCard small aria-label={`${name} port`} placeholder="Port" min={1} max={65535} decimals={0} value={port} onChange={(v) => change(id, { port: v })} />
        </>}
        <Button size="small" disabled={!specOf(entry)} aria-label={`Connect by ${name}`} onClick={() => void go()}>Connect</Button>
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
          ...(!can.net ? [] : [
            { label: names.udp, end: 'Listen on a port', onSelect: () => add('udp') },
            { label: names.tcp, end: 'Connect to a host', onSelect: () => add('tcp') },
            { label: names.udpcl, end: 'Send to a host', onSelect: () => add('udpcl') },
          ]),
          { label: names.ws, end: 'Connect to an address', onSelect: () => add('ws') },
          { label: names.ble, end: 'Look for radios', onSelect: () => (inBrowser ? void askAndConnect() : add('ble')) },
        ]}
      ><Icon name="plus" />Add link</MenuButton>
    </>
  )
}
