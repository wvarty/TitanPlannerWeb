# Connections

Tests: `C` is `packages/transports/test/connect.test.ts`, `R` is `packages/ui/test/radios.test.ts`, `L` is `packages/core/test/link/command-line.test.ts`, `S` is `auto-connect.sitl.test.ts` beside `C`, against ArduPilot, `E` is `apps/desktop/tests/connections.spec.ts`, which drives the app and its real link host against made-up vehicles. "Not proven" means that nothing here proves it. No test used real hardware.

| In Titan Planner | Source | Here | Proof |
|---|---|---|---|
| P-CONN-02 Open a serial port without resetting an ESP32 or ELRS: DTR and RTS are toggled only with `CHK_resetapmonconnect` | `MainV2.cs` doConnect | `serial.ts` `reset`, `stores/connect.ts` | Not proven: needs hardware |
| P-CONN-07 AUTO: 115200, 57600, 38400, 19200, 9600 on every port, 2 s each | `CommsSerialScan.cs` | `scan.ts` | C "finds the port and the speed ...", "ends when nothing is found ...", "says so when there is no vehicle" |
| P-CONN-08 Bluetooth LE: the Nordic UART service; writes of 180 bytes, smaller if the radio refuses them | `CommsBLE.cs` | `radios.ts`, `radio.ts` | R "Bluetooth LE ..."; E "a Bluetooth radio is found ...", with a made-up radio |
| P-CONN-09 WinUSB: the CDC interface, speed, DTR and RTS | `CommsWinUSB.cs` | `radios.ts` | R "WinUSB ...". Not run on Windows |
| P-CONN-10 `_mavlink._udp` is asked about once; the panel lists it too | `ZeroConf.cs`, `MainV2.cs` StartUDPMavlink | `zeroconf.ts`, `auto-connect.ts` | C "is connected to at the address ...", "is found, once". The question: not proven |
| P-CONN-11 USB auto-connect: known vendors, first port or the one that says MAVLink, time to start, longer after a reboot command | `USBAutoConnect.cs` | `connect.ts` UsbWatch | C, the five tests under "flight controllers" |
| Its toasts with "Turn off"; not while SETUP's firmware page is open | `USBAutoConnect.cs` | `auto-connect.ts` | Holding off: C "are left alone while ...", "and every other serial port stay closed ...". Toasts: not proven |
| P-CONN-12 The `AutoConnect` list with TP's eleven entries and JSON | `AutoConnect.cs` | `auto-list.ts`, `connect.ts` AutoList, `AutoListEditor.tsx` | C "starts as TP's", "is read as TP writes it ...", and the six after them; S, by TCP |
| P-CONN-14 `-port COM7 -baud 115200`, also `/port` and `--port` | `MainV2.cs` ProcessCommandLine | `command-line.ts`, `launch.ts` | L; E "connects, and a second start ..." |
| A file on the command line, opened with the app or dropped on the window | `MainV2.cs` OnLoad | `shell/files.ts` | L; E "... a second start of the app opens what it was given" (.waypoints, .param). .tlog and dropping: not proven |
| P-CONN-15 Ctrl+T connects without the parameters; F12 connects or disconnects | `MainV2.cs` ProcessCmdKey | `connection/keys.ts` | F12: E "a link that was lost ...". Ctrl+T: E "Ctrl+T connects ..." |
| Ctrl+R reboots the autopilot, after a question | `MainV2.cs` | `connection/keys.ts` | Not proven |
| The last port, speed, host and port under TP's keys (`comport`, `<port>_BAUD`, `TCP_host`, ...) | `MainV2.cs`, `Comms*.cs` | `stores/connect.ts` | E, TCP only |
| A lost link stays with its reason until dismissed or connected again | ours; TP leaves the dead port selected | `ConnectionPanel.tsx` | E "a link that was lost ..." |

## While a board, radio or module is flashed

| What | Where | Proof |
|---|---|---|
| The work tells the rest of the app: `firmwareBusy`, from the services for boards, from the link host for SiK radios, DroneCAN nodes and the CubeID | `services/src/firmware`, `core/src/host/flashing.ts` | `firmware.test.ts`; `sik.test.ts` "tells the app while it writes firmware ..." . DroneCAN and CubeID: that they tell it is not proven |
| The link host opens no serial port, for a link by hand, AUTO, USB auto-connect or the list. The radio's own port was open before | `serial-gate.ts`, `connect.ts` | C "and every other serial port stay closed ..."; both tests of `apps/desktop/tests/flashing.spec.ts` |
| `connect.configure {blocked}`, with the firmware page open too, keeps USB auto-connect and the list's serial entries off. A link by hand still opens | `connection/block.ts`, `auto-connect.ts`, `connect.ts` | C "are left alone while ..." |

Other ways to a vehicle (TCP, UDP, Bluetooth) stay open.

## Differences

- The `AutoConnect` list has an editor in Connection Options. In TP it is edited in `config.xml`.
- Entries of the `Video` format are skipped here; the video part reads them from the same list.
- A new network link has a field for its port, and one for its host where it has one (F-56). TP asks for each in a box of its own.
- The links are watched in the link host. The main window is told, and connects, so that its progress and its errors are shown.

## Bugs in TP fixed here

| TP | What happens | Here |
|---|---|---|
| `AutoConnect.cs`, about line 322 | The TCP video entry casts its client to the wrong type | Video entries go to the video part |
| `AutoConnect.cs` | A UDP entry keeps its socket after what it heard was ignored, so the port can't be opened by hand | The port is lent: a link that wants it gets it. C "... lets a link opened by hand have the port" |
| `AutoConnect.cs` ProcessEntry | A UDP port is listened on once. After its link is closed, nothing connects there by itself until TP is started again: a simulator that is stopped and started isn't found | Listened on again once the port is free. A link is made for a sender that wasn't there as the link was closed, or for one of those after 5 s of silence, so a link closed by hand stays closed while its vehicle goes on sending. C "listens again once its link is closed ..." |
| `AutoConnect.cs` | TCP samples stay open | Closed. C "... leaves no connection open" |
| `CommsSerialScan.cs` | Cancel doesn't stop the scan, which runs to its timeout | It stops at once, and every port is closed. C "ends when nothing is found, and at once when it is canceled" |
| `CommsBLE.cs` | Nothing is said when Bluetooth is off; a radio can be listed twice; one buffer is shared by all reads | An error; listed once; a copy for each read |
| `CommsWinUSB.cs` | DTR and RTS are never set; reads spin when there is no pipe; errors are silent | Set on opening; refused with a reason. R "sets the speed, 8N1, DTR and RTS ...", "says once that it was unplugged" |
| `MainV2.cs`, Ctrl+Y | Says "Done" whatever the vehicle answered | The answer is shown (`params/actions.ts`) |

## Not ported

- `-joy`, `-rtk`, `-cam`, `-gstream` and `-script` are read and handed to `registerLaunchOption`. Until a part of the app registers for one, it says that it isn't available.
- Opening `.bin` and `.log` files waits for the log browser to call `registerFileOpener`.
