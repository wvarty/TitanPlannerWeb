/** TP ConfigSerial.cs and its Layout. */
import { useEffect, useState, type CSSProperties } from 'react'
import rules from '../../../../../core/data/SerialOptionRules.json'
import { applyRule, crowded, mavlinkPorts, parseUarts, portsOf, speedText, type SerialRules } from '@tgcs/core/setup/serial.ts'
import { ParamBits, ParamControl, ParamSelect, useMeta } from '../../../params/index.ts'
import { Button, Card, cx, Popover } from '../../../components/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'
import { About, RebootCard, Said, Setting, SetupPage, writeAll } from './parts.tsx'

export default function Serial() {
  const key = useSelectedKey() ?? '', params = useParams(), meta = useMeta(), ports = portsOf(params.keys())
  const [uarts, setUarts] = useState<{ key: string; names: Map<number, string> }>(), [said, setSaid] = useState<string>(), [changed, setChanged] = useState(false), [open, setOpen] = useState<{ port: number; at: DOMRect }>()
  // the names the board has for its ports, by MAVFTP: not every vehicle has them
  useEffect(() => {
    const stop = new AbortController()
    link.call('ftp.read', { vehicle: key, path: '@SYS/uarts.txt' }, { signal: stop.signal }).then((b) => setUarts({ key, names: parseUarts(new TextDecoder().decode(b)) }), () => undefined)
    return () => stop.abort()
  }, [key])
  const nameOf = (n: number) => (uarts?.key === key ? uarts.names.get(n) : undefined)
  // the descriptions that come with the app have the first port's names only, and say that the others are the same
  const choices = (n: number, what: 'BAUD' | 'PROTOCOL') => {
    const name = `SERIAL${n}_${what}`, now = Math.round(params.get(name)?.value ?? 0)
    const all = (meta(name)?.values ?? meta(`SERIAL1_${what}`)?.values)?.all.map((v) => ({ value: v.value, label: v.name })) ?? []
    return all.some((v) => v.value === now) ? all : [...all, { value: now, label: what === 'BAUD' ? speedText(now) : `Protocol ${now}` }]
  }
  const protocol = async (n: number, value: number) => {
    setChanged(true)
    const r = applyRule(rules as SerialRules, params, n, value, choices(n, 'BAUD').map((s) => s.value))
    const ok = await writeAll(r.writes, key)
    const name = choices(n, 'PROTOCOL').find((v) => v.value === value)?.label ?? `Protocol ${value}`
    setSaid(ok && (r.changed.length > 0 || r.comment) ? `SERIAL${n}${nameOf(n) ? ` (${nameOf(n)!})` : ''} was set to ${name}${r.changed.length > 0 ? `: its ${r.changed.join(' and ')} ${r.changed.length > 1 || r.changed[0] === 'options' ? 'were' : 'was'} set too.` : '.'} ${r.comment}` : undefined)
  }
  const count = mavlinkPorts(params, ports), touched = () => setChanged(true)
  return (
    <SetupPage title="Serial Ports">
      {ports.length === 0 ? <About>No serial ports</About> : <div className="cards" style={{ '--least': '300px' } as CSSProperties}>
        {ports.map((n) => {
          const p = `SERIAL${n}`, options = `${p}_OPTIONS`, value = Math.round(params.get(options)?.value ?? 0), bits = meta(options)?.bitmask
          return (
            <Card key={n} aria-label={p} className={cx('port', params.get(`${p}_PROTOCOL`)?.value === -1 && 'off')} title={<>{p}{nameOf(n) && <small>{nameOf(n)}</small>}</>}>
              <Setting name="Protocol"><ParamSelect name={`${p}_PROTOCOL`} label={`Protocol of ${p}`} width={190} options={choices(n, 'PROTOCOL')} onWritten={(v) => void protocol(n, v)} /></Setting>
              <Setting name="Speed"><ParamSelect name={`${p}_BAUD`} label={`Speed of ${p}`} width={190} options={choices(n, 'BAUD')} onWritten={touched} /></Setting>
              {params.has(`BRD_SER${n}_RTSCTS`) && <Setting name="RTS/CTS"><ParamSelect name={`BRD_SER${n}_RTSCTS`} label={`RTS/CTS of ${p}`} width={190} onWritten={touched} /></Setting>}
              {params.has(options) && <Setting name="Options">{bits
                ? <Button size="small" aria-label={`Options of ${p}`} onClick={(e) => setOpen(open?.port === n ? undefined : { port: n, at: e.currentTarget.getBoundingClientRect() })}>{value === 0 ? 'None' : `${bits.all.filter((b) => (value & (2 ** b.value)) !== 0).length} set`}</Button>
                : <ParamControl name={options} label={`Options of ${p}`} onWritten={touched} />}</Setting>}
            </Card>
          )
        })}
      </div>}
      {open && <Popover anchor={open.at} label={`Options of SERIAL${open.port}`} onClose={() => setOpen(undefined)}><div style={{ padding: 12, maxHeight: 380, overflow: 'auto' }}><ParamBits name={`SERIAL${open.port}_OPTIONS`} onWritten={touched} /></div></Popover>}
      {said && <Said tone="good">{said}</Said>}
      {ports.length > 0 && <Said tone={crowded(count) ? 'caution' : undefined}>{crowded(count) ?? `${count} of ${ports.length} ports on MAVLink`}</Said>}
      {changed && <RebootCard title="Reboot to use it" before={() => setChanged(false)}>Protocol and speed apply after a reboot.</RebootCard>}
    </SetupPage>
  )
}
