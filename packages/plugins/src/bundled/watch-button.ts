import type { Plugin } from '../api.ts'

/** TP Plugins/example-watchbutton.cs */
export const manifest = { name: 'Button change', version: '0.1', author: 'Andras Schaffer / EOSBandi', permissions: ['vehicle.read' as const], settings: [] }
export const plugin: Plugin = {
  loaded: (host) => void host.mavlink.subscribe(['BUTTON_CHANGE'], ({ data }) => { host.log('BUTTON CHANGE message received', data) }),
}
