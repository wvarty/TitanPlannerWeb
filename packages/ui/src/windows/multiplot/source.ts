import { plotId, plottable, plotUnits, type Plotted } from '@tgcs/core/plots/multi-plot.ts'
import { messageById } from '@tgcs/core/mavlink/payload.ts'
import { fieldInfo } from '@tgcs/core/state/field-info.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'
import { fieldKeyName, fieldKeyTitle, fieldsOf, fieldValues, isGraphable, type FieldKey } from '../../fly/inspector/fields.ts'
import { lineName } from '../../fly/inspector/graph.ts'
import { readings } from '../../fly/inspector/watch.ts'
import { recorder, type LiveSource } from '../../plots/index.ts'

type FieldPlot = Exclude<Plotted, { status: string }>
/** The vehicle it names, on the selected one's link before any other. Undefined while there is none. */
export function keyOf(p: FieldPlot, vehicles: readonly VehicleInfo[], selected: VehicleInfo | undefined): FieldKey | undefined {
  const same = vehicles.filter((v) => v.sysid === p.sysid && v.compid === p.compid)
  const v = same.find((o) => o.linkId === selected?.linkId) ?? same[0]
  const def = messageById(p.msgid)
  return v && def && { vehicle: v.key, sysid: p.sysid, compid: p.compid, msgid: p.msgid, message: def.name, field: p.field }
}
export interface PlotText { title: string; tip: string; units: string }
/** What a graph is called. The system is said when it is not the selected one's. */
export function textOf(p: Plotted, units: DisplayUnits, custom: ReadonlyMap<string, string>, selected: VehicleInfo | undefined): PlotText {
  if ('status' in p) return { title: custom.get(p.status) ?? p.status, tip: `Status: ${custom.get(p.status) ?? fieldInfo[p.status]?.text ?? p.status}`, units: plotUnits(p.status, units, custom) }
  const def = messageById(p.msgid)
  const k = { ...p, vehicle: '', message: def?.name ?? `Message ${p.msgid}` }
  return { title: fieldKeyName(k) + (selected && selected.sysid !== p.sysid ? `  (System ${p.sysid})` : ''), tip: fieldKeyTitle(k), units: def?.fields.find((f) => f.name === p.field)?.units ?? '' }
}
export function sourceOf(p: Plotted, text: PlotText, key: FieldKey | undefined): LiveSource {
  const id = plotId(p)
  if ('status' in p) return { id: `${id} ${text.units}`, file: `Status.${p.status}`, names: [text.title], units: text.units, samples: (n) => recorder.last([p.status], n) }
  const f = messageById(p.msgid)?.fields.find((x) => x.name === p.field)
  return {
    id: `${id} ${key?.vehicle}`, file: key ? fieldKeyName(key) : p.field, names: Array.from({ length: Math.max(1, f?.array ?? 1) }, (_, i) => lineName(p.field, i, Math.max(1, f?.array ?? 1))), units: text.units,
    samples: (n) => (f && key ? readings(key.vehicle, key.message).slice(-n).flatMap((r) => {
      const values = fieldValues(f, r.data)
      return values ? [{ time: r.time, values }] : []
    }) : []),
  }
}

export interface Offer { plot: Plotted; text: string }
/** Status values first, then the fields of each message heard. TP MultiPlotPicker.cs. */
export function offers(heard: readonly { vehicle: VehicleInfo; msgids: readonly number[] }[], custom: ReadonlyMap<string, string>): Offer[] {
  const status = plottable().flatMap((name): Offer[] => {
    if (name.startsWith('customfield') && !custom.has(name)) return []
    const about = custom.get(name) ?? fieldInfo[name]!.text
    return [{ plot: { status: name, derivative: false }, text: `Status: ${name}${about && about !== name ? `  (${about})` : ''}` }]
  })
  const seen = new Set<string>()
  const fields = [...heard].sort((a, b) => a.vehicle.sysid - b.vehicle.sysid || a.vehicle.compid - b.vehicle.compid).flatMap(({ vehicle: v, msgids }) => msgids
    .flatMap((id) => messageById(id) ?? []).sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((def) => fieldsOf(def).filter(isGraphable).flatMap((f): Offer[] => {
      const plot = { sysid: v.sysid, compid: v.compid, msgid: def.id, field: f.name, derivative: false }
      // heard on two links, it is one
      if (seen.has(plotId(plot))) return []
      seen.add(plotId(plot))
      return [{ plot, text: `${fieldKeyTitle({ ...plot, vehicle: v.key, message: def.name })}${f.units ? `  [${f.units}]` : ''}` }]
    })))
  return [...status, ...fields]
}
/** Every word has to be there. */
export function searchOffers(list: readonly Offer[], text: string): readonly Offer[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return words.length ? list.filter((o) => words.every((w) => o.text.toLowerCase().includes(w))) : list
}
/** A press on a row: alone, with Ctrl or Shift as in any list. */
export function pick(chosen: ReadonlySet<number>, at: number, from: number, how: { toggle: boolean; range: boolean }): Set<number> {
  if (how.range && from >= 0) return new Set([...(how.toggle ? chosen : []), ...Array.from({ length: Math.abs(at - from) + 1 }, (_, i) => Math.min(at, from) + i)])
  if (!how.toggle) return new Set([at])
  const next = new Set(chosen)
  if (!next.delete(at)) next.add(at)
  return next
}
