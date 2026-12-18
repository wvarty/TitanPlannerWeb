/** TP ConfigGPSOrder.cs and its Layout. */
import { Card, Select } from '../../../components/index.ts'
import { useParams } from '../../../stores/index.ts'
import { Setting, SetupPage, writeAll } from '../mandatory/parts.tsx'
import { has, Missing, NeedsReboot } from './parts.tsx'
import { nameOf, whole } from './slots.ts'

const SET = ['GPS1_CAN_OVRIDE', 'GPS2_CAN_OVRIDE'] as const
const FOUND = [['GPS1_CAN_NODEID', 'GPS_CAN_NODEID1'], ['GPS2_CAN_NODEID', 'GPS_CAN_NODEID2']] as const

export default function GpsOrder() {
  const params = useParams()
  if (!has(params, ...SET)) return <SetupPage title="CAN GPS Order"><Missing>This vehicle has no GPS on a CAN port, or its firmware can't set their order.</Missing></SetupPage>
  const set = SET.map((n) => whole(params, n)), found = FOUND.map((n) => whole(params, nameOf(params, ...n)))
  const nodes = [...new Set([...set, ...found])].filter((n) => n !== 0).sort((a, b) => a - b)
  const pick = (gps: 0 | 1, node: number) => {
    const other = 1 - gps, was = set[gps]!
    if (node === was) return
    // picking the other's node swaps them
    const swap = node !== 0 && params.has(SET[other]!) && set[other] === node
    void writeAll([...(swap ? [{ name: SET[other]!, value: was }] : []), { name: SET[gps], value: node }])
  }
  return (
    <SetupPage title="CAN GPS Order">
      <div className="opt-page col g12">
        <div className="cards">
          <Card title="Which GPS is the first">
            {([0, 1] as const).filter((g) => params.has(SET[g])).map((g) => (
              <Setting key={g} name={`GPS ${g + 1}`} hint={found[g] ? `Node ${found[g]} now.` : 'None has answered.'}>
                <Select label={`GPS ${g + 1}`} width={220} value={set[g]!} onChange={(n: number) => pick(g, n)} options={[{ value: 0, label: 'Whichever answers first' }, ...nodes.map((n) => ({ value: n, label: `Node ${n}` }))]} />
              </Setting>
            ))}
            {!params.has(SET[1]) && <p className="about">There is only one GPS. A second one shows here once its type is set, in the full parameter list.</p>}
          </Card>
        </div>
        <NeedsReboot names={() => false} always={SET}>The flight controller only gives them their places as it starts.</NeedsReboot>
      </div>
    </SetupPage>
  )
}
