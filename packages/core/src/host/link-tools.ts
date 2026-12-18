import type { linkToolsMethods } from '../api/link-tools.ts'
import { LinkError, type Link, type Vehicle } from '../link/index.ts'
import type { FeatureFactory } from './feature.ts'
import { sharedState } from '../state/shared.ts'

export const linkTools: FeatureFactory<typeof linkToolsMethods> = (ctx) => {
  const sendable = (key: string): [Link, Vehicle] => {
    const [link, v] = ctx.at(key)
    if (!link.isOpen || link.playback) throw new LinkError('Not connected')
    if (link.readOnly) throw new LinkError('This link is read only')
    return [link, v]
  }
  const names = () => Object.fromEntries(sharedState.customFieldNames)
  sharedState.onCustomField = () => ctx.emit('customFields', names())
  return {
    handlers: {
      'vehicle.sendText': ({ vehicle, severity, text }) => {
        const [link, v] = sendable(vehicle)
        link.send('STATUSTEXT', { severity, text }, v)
      },
      'vehicle.sendSystemTime': ({ vehicle }) => {
        const [link, v] = sendable(vehicle)
        link.send('SYSTEM_TIME', { time_unix_usec: BigInt(Date.now()) * 1000n, time_boot_ms: 0 }, v)
      },
      'vehicle.setAltOffset': ({ vehicle, offset }) => {
        ctx.at(vehicle)[1].state.altoffsethome = offset
      },
      'link.setProtocol': ({ linkId, mavlink2, signing }) => {
        const link = ctx.links().find((l) => l.id === linkId)
        if (!link) throw new LinkError('Not connected')
        const all = link.visibleVehicles
        if (signing && all.some((v) => !v.signingKey)) throw new LinkError('There is no signing key for this vehicle. Set one up in the Signing window first.')
        for (const v of all) {
          if (mavlink2 !== undefined) v.mavlinkv2 = mavlink2
          if (signing !== undefined) v.signing = signing
          // a signature is a part of MAVLink 2 only
          if (v.signing) v.mavlinkv2 = true
        }
      },
      'state.customFields': ({ known }) => {
        for (const [field, name] of Object.entries(known)) {
          if (!sharedState.customFieldNames.has(field) && ![...sharedState.customFieldNames.values()].includes(name)) sharedState.customFieldNames.set(field, name)
        }
        return names()
      },
    },
    stop: () => { sharedState.onCustomField = undefined },
  }
}
