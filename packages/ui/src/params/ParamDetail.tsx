import { choicesOf, numberStep } from '@tgcs/core/params/metadata.ts'
import { formatParam } from '@tgcs/core/params/files.ts'
import { IconButton, KeyValue, LinkButton, Slider } from '../components/index.ts'
import { desktop } from '../stores/index.ts'
import { BitTicks, change, OptionSelect, StepButtons, ValueInput, type EditProps } from './editors.tsx'
import { setFavorite } from './favorites.ts'
import { withLinks } from './format.ts'

const open = (url: string) => void desktop.call('shell.openExternal', { url }).catch(console.error)
/** A description with its web addresses to press. */
export const Described = ({ text }: { text: string }) => withLinks(text).map((part, i) => (i % 2 ? <LinkButton key={i} className="wrapping" onClick={() => open(part)}>{part}</LinkButton> : part))

/** All there is to one parameter, beside the table. */
export function ParamDetail({ table, row, onVehicle, offline }: EditProps & { /** what the vehicle has, as text */ onVehicle: number; offline: boolean }) {
  const { meta } = row
  const choices = choicesOf(meta)
  const s = choices ? undefined : numberStep(meta)
  const unit = meta?.units ? ` ${meta.units}` : ''
  const vehicle = formatParam(onVehicle, row.type)
  return (
    <>
      <div className="fx"><span className="id t2 grow el sel-text">{row.name}</span><IconButton icon="star" className={row.favorite ? 'fav on' : 'fav'} label="Favorite" pressed={row.favorite} onClick={() => setFavorite(row.name, !row.favorite)} /></div>
      {meta?.humanName && <h2 className="h2">{meta.humanName}</h2>}
      {meta?.description && <p className="t2 about sel-text"><Described text={meta.description} /></p>}
      <div className="fx g6"><ValueInput key={row.name} table={table} row={row} big className="grow" /><StepButtons table={table} row={row} className="tall" /></div>
      {s && s.max > s.min && (
        <div className="col g4">
          <Slider label={`${row.name} slider`} value={row.value} min={s.min} max={s.max} step={s.increment} disabled={meta?.readOnly ?? false} onChange={(v) => void table.set(row.name, v)} />
          <div className="fx n s12 t3"><span className="grow">{s.min}</span><span>{s.max}</span></div>
        </div>
      )}
      {choices && (choices.areBits ? <BitTicks table={table} row={row} /> : <OptionSelect table={table} row={row} />)}
      <div className="col param-facts">
        {!offline && <KeyValue name="On the vehicle">{vehicle}{unit}</KeyValue>}
        {row.defaultText !== undefined && <KeyValue name="Default">{row.defaultText}{unit}</KeyValue>}
        {meta?.rangeText && !s && !choices && <KeyValue name="Range">{meta.rangeText}</KeyValue>}
        {meta?.increment !== undefined && <KeyValue name="Steps of">{meta.increment}</KeyValue>}
        {meta?.readOnly ? <KeyValue name="Changed by">The vehicle only</KeyValue> : meta && <KeyValue name="Takes effect">{meta.rebootRequired ? 'After a reboot' : 'Straight away'}</KeyValue>}
      </div>
      {!meta?.readOnly && (
        <div className="fx g12 s12">
          {row.state !== 'same' && <LinkButton onClick={() => table.revert(row.name)}>Back to {vehicle}</LinkButton>}
          {row.defaultText !== undefined && row.defaultText !== row.text && <LinkButton onClick={() => void change(table, row.name, row.defaultText!)}>Use default</LinkButton>}
        </div>
      )}
    </>
  )
}
