import { useEffect, useState } from 'react'
import type { RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import { Dot } from '../../components/index.ts'
import { link } from '../../stores/index.ts'
import { showWindow } from '../WindowHost.tsx'

/** On the FLY map once a transmitter was heard. TP Plugins/OpenDroneID2/OpenDroneID_Map_Status.cs; a press opens the window, where the emergency is. */
export function RemoteIdStatus() {
  const [state, setState] = useState<RemoteIdState>()
  useEffect(() => {
    void link.call('remoteid.state', {}).then(setState, () => {})
    return link.on('remoteid', setState)
  }, [])
  if (!state?.status.text || (!state.found && !state.emergency)) return null
  const { text, tone } = state.status
  return <button type="button" className="card s12" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, padding: '4px 10px', width: 'fit-content', pointerEvents: 'auto' }} onClick={() => showWindow('remoteid')}><Dot {...(tone !== 'off' && { tone })} />{text}</button>
}
