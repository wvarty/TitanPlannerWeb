import type { RemoteIdIdentity } from '@tgcs/core/outputs/opendroneid.ts'
import type { readSetting } from '../../stores/index.ts'

type Read = typeof readSetting
const start = { ODID_OP_ID_type: 0, ODID_SELF_ID_type: 0, ODID_UAS_ID_type: 0, ODID_UA_type: 0 } as const
/** What the settings say of who flies. TP keeps the UAS ID; the others are kept here too. */
export function identityOf(read: Read): RemoteIdIdentity {
  return {
    uasId: read('ODID_UAS_ID', ''), uasIdType: read('ODID_UAS_ID_type', start.ODID_UAS_ID_type), uaType: read('ODID_UA_type', start.ODID_UA_type),
    operatorId: read('ODID_OP_ID', ''), operatorIdType: read('ODID_OP_ID_type', start.ODID_OP_ID_type), selfIdType: read('ODID_SELF_ID_type', start.ODID_SELF_ID_type), selfId: read('ODID_SELF_ID', ''),
  }
}
identityOf.start = start
