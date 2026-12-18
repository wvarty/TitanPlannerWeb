/** The messages the planner itself uses, as dsdl.ts gives them. The definitions are in generated/definitions.ts. */

// type aliases and not interfaces, for them to go as a DsdlStruct
export type NodeStatus = { uptime_sec: number; health: number; mode: number; sub_mode: number; vendor_specific_status_code: number }
export type GetNodeInfoResponse = {
  status: NodeStatus
  software_version: { major: number; minor: number; optional_field_flags: number; vcs_commit: number; image_crc: bigint }
  hardware_version: { major: number; minor: number; unique_id: number[] | Uint8Array; certificate_of_authenticity: Uint8Array }
  name: Uint8Array
}
export type ParamValue = { empty?: {}; integer_value?: bigint | number; real_value?: number; boolean_value?: number; string_value?: Uint8Array }
export type GetSetResponse = { value: ParamValue; default_value: ParamValue; max_value: ParamValue; min_value: ParamValue; name: Uint8Array }
export type FilePath = { path: Uint8Array }
export type FileError = { value: number }
export type LogMessage = { level: { value: number }; source: Uint8Array; text: Uint8Array }
export type Allocation = { node_id: number; first_part_of_unique_id: boolean; unique_id: Uint8Array }
export type Targetted = {
  protocol: { protocol: number }; target_node: number; serial_id: number; options: number; baudrate: number; buffer: Uint8Array
}

export const NODE_STATUS = 'uavcan.protocol.NodeStatus'
export const GET_NODE_INFO = 'uavcan.protocol.GetNodeInfo'
export const GET_SET = 'uavcan.protocol.param.GetSet'
export const EXECUTE_OPCODE = 'uavcan.protocol.param.ExecuteOpcode'
export const RESTART_NODE = 'uavcan.protocol.RestartNode'
export const BEGIN_FIRMWARE_UPDATE = 'uavcan.protocol.file.BeginFirmwareUpdate'
export const FILE_READ = 'uavcan.protocol.file.Read'
export const FILE_WRITE = 'uavcan.protocol.file.Write'
export const FILE_GET_INFO = 'uavcan.protocol.file.GetInfo'
export const FILE_DIRECTORY = 'uavcan.protocol.file.GetDirectoryEntryInfo'
export const ALLOCATION = 'uavcan.protocol.dynamic_node_id.Allocation'
export const LOG_MESSAGE = 'uavcan.protocol.debug.LogMessage'
export const CAN_STATS = 'dronecan.protocol.CanStats'
export const TRANSFER_STATS = 'dronecan.protocol.Stats'
export const RTCM_STREAM = 'uavcan.equipment.gnss.RTCMStream'
export const MOVING_BASELINE = 'ardupilot.gnss.MovingBaselineData'
export const TARGETTED = 'uavcan.tunnel.Targetted'

/** uavcan.protocol.NodeStatus */
export const HEALTH = { OK: 0, WARNING: 1, ERROR: 2, CRITICAL: 3 } as const
export const MODE = { OPERATIONAL: 0, INITIALIZATION: 1, MAINTENANCE: 2, SOFTWARE_UPDATE: 3, OFFLINE: 7 } as const
