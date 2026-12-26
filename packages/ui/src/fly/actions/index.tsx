import './actions.css'
import { useDisplay } from '../../stores/display.ts'
import { useLinks, useParams, useSelectedVehicle } from '../../stores/index.ts'
import { useTouch } from '../../stores/form.ts'
import { ActionTiles } from '../touch/ActionTiles.tsx'
import { shownFor } from './actions.ts'
import { Changes, Flight, Mission, More, QuickModes } from './cards.tsx'
import { Aux, Relays, Servos } from './outputs.tsx'

/** TP Controls/FlightDataActions.cs: what is done to the vehicle in flight, and its servos, relays and aux functions. */
export default function Actions() {
  const v = useSelectedVehicle()
  const open = useLinks((s) => v !== undefined && s.links[v.linkId]?.state === 'open' && !s.links[v.linkId]?.readOnly)
  const params = useParams()
  const display = useDisplay(), touch = useTouch()
  const shown = shownFor(open, v?.firmware, params, v?.paramCount ?? 0)
  const to = open ? v : undefined
  // what was picked, typed and last set is one vehicle's
  const key = v?.key ?? ''
  // TP has a tab for the Basic layout with Loiter, RTL and Auto alone: FlightData.Designer.cs tabActionsSimple
  if (!display.displayAdvActionsTab) return <div className="actions scroll grow"><div className="page-in"><QuickModes key={key} v={to} /></div></div>
  if (touch) return <div className="scroll grow"><ActionTiles key={key} v={v} to={to} shown={shown} /></div>
  return (
    <div className="actions scroll grow" tabIndex={-1}>
      <div className="col g4 page-in">
        <div className="actions-cols">
          <div className="col g4"><Flight key={key} v={to} /><Changes key={`${key} changes`} v={to} circles={shown.circles} /></div>
          <div className="col g4"><Mission key={key} v={to} lands={shown.lands} /><More key={`${key} more`} v={to} mount={shown.mount} /></div>
        </div>
        <div className="actions-outs">
          <Servos key={`${key} servos`} v={to} />
          <div className="actions-cols outs"><Relays key={`${key} relays`} v={to} relays={shown.relays} /><Aux key={`${key} aux`} v={to} /></div>
        </div>
      </div>
    </div>
  )
}
