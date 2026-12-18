# DroneCAN/UAVCAN

Rows P-SETUP-22, P-OUT-13, P-FIX-07 and P-UP-14. Titan Planner (TP) files: `GCSViews/ConfigurationView/ConfigDroneCAN.cs` and its `Layout`, `Controls/DroneCANParams.cs`, `DroneCANFileUI.cs`, `DroneCANInspector.cs`, `ExtLibs/DroneCAN`.

Tests: `core` is `packages/core/test/dronecan`, `host` is `packages/outputs/test/dronecan.test.ts` (an SLCAN adapter made up behind TCP, and real multicast), `sitl` is `apps/desktop/test/can-rtk.sitl.test.ts`, `e2e` is `apps/desktop/tests/dronecan.sitl.spec.ts` (the app and ArduPilot, with a simulated node on ArduPilot's bus). No CAN hardware was used.

| TP | Ours | Proof |
|---|---|---|
| Message types, their ids and signatures | `core/src/dronecan/dsdl.ts`, `data` | core: the 205 of TP match |
| Transfers: frames, toggle, CRC, transfer ids | `transfer.ts` | core; sitl |
| MAVLink, CAN 1 and 2: `CAN_FORWARD`, `CAN_FRAME`, `CANFD_FRAME`, the filter | `outputs/src/dronecan.ts` | sitl (CAN 1, `CAN_FRAME`); CAN FD not proven |
| SLCAN on an adapter; on the autopilot, with `CAN_SLCAN_*` and its messages | the same, `prepareSlcan` | host (an adapter); on an autopilot: not proven |
| Multicast, CAN 1 and 2, on a chosen adapter | `MulticastBus` | host; sitl |
| Nodes with name, mode, health, time, hardware, firmware; "Silent for" after 5 s; the own node 127 | `setup/pages/dronecan/DroneCan.tsx` | e2e |
| Parameters: read, filter, write, keep, load and save a file | `Node.tsx` | host; sitl; e2e, except the file |
| Letters typed as a value change nothing (P-FIX-07) | the number field puts the old value back | e2e |
| Firmware: the newest, beta, or a file | `firmware.canFile`, `update.ts` | file: sitl, e2e; the search: `packages/core/test/firmware`; its download: not proven |
| Check for updates | `firmware.canNewer` | the choice: core; on the page: not proven |
| Files: list, download, upload | `Node.tsx` | host; download: e2e |
| Restart the node | after a question | core; on the page: not proven |
| Statistics of the bus and the messages | `Details` | host |
| What the nodes say, the last 100 | `DroneCan.tsx` | host |
| Inspector, with a graph | `Inspector.tsx`, a window | e2e |
| Which messages are passed on | `Filter` | not proven |
| GPS Over TCP, with and without lock | `dronecan.gps` | host; on the page: not proven |
| Log to a file | `logDir` | host |
| Leaving the page lets the bus go | `dronecan.disconnect` | e2e |

## Other than TP

- The check for updates compares whole versions, and takes the newest. TP compares the two numbers one by one, so it misses 2.0 for a node with 1.9, and it takes the first one in the list.
- Only the answer of the node that was asked counts, and only frames of the bus that was chosen.
- A parameter with an empty value doesn't end the list.
- An update is done once the node has read the last piece, the empty one included when the size is a multiple of 256.
- A restart is asked for once. TP asks up to four times.
- GPS Over TCP listens on this computer only. TP opens it to the whole network.
- Over MAVLink we don't hand out node ids, as the autopilot does.
- "Compare" isn't a button: a file that is loaded marks what differs, to be written.
- GPS Over TCP without locking the GPS's port is an entry of its own in the node's menu; TP has it on Ctrl, and only leaves the lock out of its first messages, so the next one locks the port after all.
