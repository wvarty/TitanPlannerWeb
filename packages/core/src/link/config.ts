/** Settings the links share, with TP's defaults. */
export interface LinkConfig {
  /** TP MAVLinkInterface.gcssysid */
  gcsSysid: number
  /** hz by stream, TP's CurrentState.rate*backup; -1 leaves a stream alone */
  rates: { attitude: number; position: number; status: number; rc: number; sensors: number }
  /** seconds, TP CONNECT_TIMEOUT_SECONDS */
  connectTimeout: number
  useMavFtpParams: boolean
  autoParamCommit: boolean
  /** status text of this severity or worse is shown on the HUD; TP's "severity" */
  severity: number
  /** no warning that there is no RC receiver; TP's "norcreceiver" */
  noRcReceiver: boolean
  appName: string
  /** keys tried on a signed packet whose signer we don't know yet, TP MAVAuthKeys */
  authKeys: Uint8Array[]
}
export const defaultLinkConfig = (): LinkConfig => ({
  gcsSysid: 255,
  rates: { attitude: 4, position: 2, status: 2, rc: 2, sensors: 2 },
  connectTimeout: 30,
  useMavFtpParams: true,
  autoParamCommit: true,
  severity: 4,
  noRcReceiver: false,
  appName: 'Titan Planner Next',
  authKeys: [],
})
