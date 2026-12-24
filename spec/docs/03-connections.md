# 03. Connections

**Requirement: every way Titan Planner can connect to a vehicle works in Titan Planner Web.** This document lists them all, where each is implemented in TP, and how to build it. Each has a parity ID used in `07-parity-matrix.md`.

All transports live in `packages/transports` and run in the link host. Each implements one interface:

```ts
interface Transport {
  readonly id: string            // stable: "serial:COM7", "udp:14550", ...
  readonly label: string         // shown in the Connection panel
  open(): Promise<void>
  close(): Promise<void>
  write(data: Uint8Array): Promise<void>
  readonly onData: Event<Uint8Array>
  readonly onState: Event<'opening' | 'open' | 'closed' | { error: string }>
  readonly stats: { bytesIn: number; bytesOut: number }
}
```

It mirrors TP's `ICommsSerial` (`ExtLibs/Interfaces`), which every TP link implements.

## Link types

| ID | Type | TP name in the port list | TP source | How to build | Notes that must survive the port |
|---|---|---|---|---|---|
| P-CONN-01 | Serial port | the port's name (COM7, `/dev/ttyACM0`, with the device's friendly name) | `ExtLibs/Comms/CommsSerialPort.cs`, `ExtLibs/Comms/System.IO.Ports/`, port list in `MainV2.cs` (about lines 1550 to 1640) | A maintained Node serial library (recommend `serialport`; verify). | Baud list from `Controls/ConnectionControl.resx`. The port list follows plug and unplug and is re-read each time the list opens. Friendly names and USB VID and PID shown as TP does. |
| P-CONN-02 | Serial, ESP32 and ELRS safe | same | `MainV2.cs` about lines 1730 to 1800 and 1940 (DTR and RTS handling), TP_CHANGES "ELRS" | Set DTR and RTS in the order TP does on open, and drop RTS before DTR on close | Connecting to or disconnecting from an ESP32 over USB serial must never reset it. Test with a real ELRS transmitter. |
| P-CONN-03 | TCP client | `TCP` | `ExtLibs/Comms/CommsTCPSerial.cs` | `node:net` | Host and port prompt with last values remembered; reconnect behaviour as TP |
| P-CONN-04 | UDP listen | `UDP` | `ExtLibs/Comms/CommsUdpSerial.cs` | `node:dgram`, bind the port, learn the remote endpoint from the first datagram, reply there | Default port 14550. Several vehicles on one socket. |
| P-CONN-05 | UDP client | `UDPCl` | `ExtLibs/Comms/CommsUDPSerialConnect.cs` | `node:dgram`, send to host and port | |
| P-CONN-06 | WebSocket | `WS` | `ExtLibs/Comms/CommsWebSocket.cs` | Node's WebSocket client or `ws` | Binary frames carry raw MAVLink |
| P-CONN-07 | AUTO | `AUTO` | `MainV2.cs` (case `"AUTO"`, about line 1847), `ExtLibs/Utilities/CommsSerialScan.cs` | Scan serial ports and bauds for a MAVLink heartbeat; connect to the first | Same scan order and bauds as TP |
| P-CONN-08 | Bluetooth LE | `BLE_…` custom ports | `ExtLibs/Comms/CommsBLE.cs` | Read the source for the services and characteristics it uses, then implement with a Node BLE library or with Web Bluetooth in a renderer proxying bytes to the link host. Spike both. | The scan must not crash the app when Bluetooth is on (TP fixed this) |
| P-CONN-09 | WinUSB | `WINUSB_VID_…` custom ports | `ExtLibs/Comms/CommsWinUSB.cs` (bulk in `0x81`, bulk out `0x01`, two device interface GUIDs) | libusb through a Node USB library, bulk transfers on the same endpoints | Windows first. On macOS and Linux the same devices are reachable through libusb; confirm with hardware. |
| P-CONN-10 | Zero-configuration discovery | `ZeroConf <host>` extra entries | `ExtLibs/Utilities/ZeroConf.cs` (browses `_mavlink._udp`, and `_rtsp._udp` for video) | An mDNS browser library | Discovered endpoints appear in the Connection panel under "Found on this network" |
| P-CONN-11 | USB auto-connect | automatic | `Utilities/USBAutoConnect.cs` | Watch for serial devices whose USB IDs match TP's list (`VID_0483&PID_5740`, `VID_1209`, `VID_2DAE`, `VID_3162`, `VID_26AC`, `VID_27AC`, `VID_1FC9`, `VID_2341`; copy the list and its exclusions from the source) and connect | Toast on auto-connect. Setting to turn it off ("Connect automatically over USB" in mock `ConnNone`). |
| P-CONN-12 | Network auto-connect | automatic | `ExtLibs/Utilities/AutoConnect.cs` | Entries with protocol (TCP, UDP, serial), format (MAVLink or video), port and enabled flag. Defaults: UDP 14550 and 14551 MAVLink enabled; TCP 127.0.0.1:5760 off; serial 57600 off | Editable list, as TP's Connection Options |
| P-CONN-13 | Telemetry log file | FLY, Logs, Load Log (the panel has no button of its own, by the maintainer) | `ExtLibs/Comms/CommsFile.cs` | File replay transport with a clock | See Logs in `02` |
| P-CONN-14 | Command-line connect | start-up arguments | `MainV2.cs` (search for the argument parsing of `tcp`, `udp`, `udpcl`, serial) | Same argument forms | Used by scripts and shortcuts |
| P-CONN-15 | Connect without parameters | Ctrl+T | `MainV2.cs` shortcut "Open the connection without downloading the parameters" | Flag on connect | |
| P-CONN-16 | Several links at once | Connection Options, "Connect Another Vehicle" | `Controls/ConnectionOptions.cs`, `Controls/LinkWindow.cs` | The link manager holds any number of links | Mock `ConnOpen` shows two links and three vehicles |
| P-CONN-17 | Several vehicles on one link | system ID selector | `MainV2.cs`, `ExtLibs/ArduPilot/Mavlink/MAVList.cs` | Vehicle registry keyed by link, system and component | Other vehicles' parameters load in the background. "Ask before switching to an armed vehicle" is in the mock; removed by the maintainer, as TP switches without asking (11-decisions-needed.md, F-30). |
| P-CONN-18 | MAVLink over `SERIAL_CONTROL` | used by tools | `ExtLibs/ArduPilot/Mavlink/MAVLinkSerialPort.cs` | A `Transport` backed by a vehicle | Terminal, REPL, SiK radio config, GPS inject |
| P-CONN-19 | SSH | terminal, SCP and SFTP log download | `Utilities/SSHTerminal.cs`, `Log/LogDownloadscp.cs` | A Node SSH library | Current key exchanges and ciphers |
| P-CONN-20 | Signing | key setup window | `Controls/AuthKeys.cs` | See `02` | Per-link signing with stored keys |

### Extra connections and custom ports

TP lets plugins and platforms add entries to the port list (`ExtraConnectionList`, and custom port providers registered with a name pattern such as `BLE_.*` and `WINUSB_VID_.*`). Keep this as a registry: `registerPortProvider({ list(): PortInfo[], open(port): Transport })`, so plugins can add link types.

## Outputs and inputs alongside the vehicle link

| ID | Feature | TP source | Notes |
|---|---|---|---|
| P-OUT-01 | MAVLink Mirror (forwarding) | `Controls/SerialOutputPass.cs` | TCP host, TCP client, UDP host, UDP client, serial; add and stop while connected; a TCP listener accepts a new client without failing; optional write access |
| P-OUT-02 | NMEA output | `Controls/SerialOutputNMEA.cs` | Vehicle position as NMEA over serial, TCP or UDP; UTC date; rates read the same in any locale; Ctrl+G |
| P-OUT-03 | Cursor on Target | `Controls/SerialOutputCoT.cs`, `CotOutput.cs`, `CotSender.cs`, `CotTransports.cs` | Transports: UDP unicast, UDP multicast (default group 239.2.3.1 port 6969, sent from each suitable adapter), TCP client, TCP server, serial |
| P-OUT-04 | microdrones output | `Controls/SerialOutputMD.cs` | As TP |
| P-OUT-05 | Support Proxy | `Controls/SerialSupportProxy.cs` | As TP |
| P-OUT-06 | Follow Me | `Controls/FollowMe.cs` | NMEA GPS in from a serial port; sends guided targets |
| P-OUT-07 | Moving Base | `Controls/MovingBase.cs` | Serial or TCP; re-opens a serial port after a TCP server was used |
| P-OUT-08 | RTK and GPS inject | `GCSViews/ConfigurationView/ConfigSerialInjectGPS.cs`, `ExtLibs/Comms/CommsNTRIP.cs`, `ExtLibs/Comms/CommsInjection.cs` | Sources: serial, TCP, UDP, NTRIP (with GGA from the live vehicle position). RTCM parsing, survey-in, base position store, per-constellation signal bars |
| P-OUT-09 | Built-in HTTP server | `Utilities/httpserver.cs` | Port 56781. Endpoints include `/`, `/hud.html`, HUD image, `/location.kml`, `/network.kml`, `/wps.kml`, `/georefnetwork.kml`, `/guided?` (localhost only), `/websocket/raw`, `/websocket/server`, static `.js`, `.css`, `.htm`. Keep the hardening: connection limits, no path traversal. Read the source for the complete list. |
| P-OUT-10 | ADS-B in | `ExtLibs/Utilities/adsb.cs` | Live traffic from adsb.fi by default about once a second, adsb.lol (needs a User-Agent; respect its rate limit), any ADSBExchange-style URL, a local receiver; built-in endpoint |
| P-OUT-11 | Antenna tracker | `Antenna/` | Maestro and ArduTracker serial protocols |
| P-OUT-12 | SiK and RFD radios | `SikRadio/`, `Radio/` | AT command configuration over the port or through MAVLink, firmware upload (`Uploader.cs`, `XModem.cs`, `IHex.cs`), RFD900 tools |
| P-OUT-13 | DroneCAN and SLCAN | `GCSViews/ConfigurationView/ConfigDroneCAN.cs`, `ExtLibs/DroneCAN` (find in `reference/tp-file-index.txt`) | SLCAN over serial and MAVLink CAN forwarding; node list, parameters, firmware update, inspector |
| P-OUT-14 | Remote ID | `ExtLibs/ArduPilot/OpenDroneID.cs`, `Plugins/OpenDroneID2` | As TP |

## The Connection panel (the redesign)

Mocks: `ConnOpen`, `ConnNone`, `Size1024Conn`, and the chip in every top bar.

- **One chip** at the top right replaces TP's port drop-down, baud drop-down, system-ID drop-down, link stats label and Connect button. Connected: green dot, vehicle name, "1 of 3" when there is more than one vehicle, link quality percent. Not connected: "Not connected".
- **Pressing it docks a 336 px panel on the right** and the page moves left (at window widths under 1200 px the panel slides over the page instead).
- **Connected** (`ConnOpen`): a list of vehicles (name, type, system ID, mode, armed state, battery, link). Pressing a vehicle makes it the one commands go to; it is marked Active. Below: the links, each with its type, address, rates, quality and a Disconnect button; the endpoints below; Connection Options…; Link Stats.
- **Not connected** (`ConnNone`): "Available endpoints:" lists serial devices and USB flight controllers with a Connect button each and a baud field; "Connect automatically over USB"; **+ Add link**, under the last of them, adds a UDP, TCP, UDP client, WebSocket or Bluetooth link to the list, to be filled in there (F-35); AUTO; WinUSB devices when present; discovered network vehicles; Connection Options…; Open a Tlog.
- Nothing TP's corner can do may be missing: every row of the table above must be reachable from this panel.
- Do **not** add a "Last used" list or a "Look again" button. Both were proposed and rejected.

## Behaviour to preserve on connect and disconnect

Port from `MainV2.cs` `doConnect` and `doDisconnect` (about lines 1819 to 2400):

1. Open the transport, start the tlog and rlog.
2. Wait for heartbeats; pick the vehicle; show the connect window with firmware, board and frame (mock `Connect`).
3. Download parameters (MAVFTP when available, else by list), showing count and progress. Cancel works.
4. Read home, mission, fence and rally in the background without blocking the window.
5. Set stream rates; start the other vehicles' background parameter fetch.
6. Update the top bar, load the Dashboard, fire the auto-connect toast if it was automatic.
7. On disconnect: stop cleanly, close the tlog, tear down the 3D map's vehicle, leave the last position on the map as TP does.

Every failure path in that code (no heartbeat, wrong baud, port in use, parameter timeout) has a message. Port the messages.

## Tests

| What | How |
|---|---|
| TCP, UDP listen, UDP client, WebSocket | SITL in CI exposing each; connect, fly a short mission, disconnect |
| Serial | Virtual serial pair in CI (`socat` on Linux and macOS, a null-modem driver on Windows) carrying SITL; plus hardware checklist |
| AUTO, USB auto-connect | Virtual ports in CI for the logic; hardware checklist for real boards |
| BLE, WinUSB, ELRS no-reset, SiK | Hardware checklist in `09-testing-and-acceptance.md`, run on each release |
| Multi-vehicle | SITL swarm on one UDP port |
| Outputs | Loopback sockets asserting the bytes match TP's output for the same input tlog |
