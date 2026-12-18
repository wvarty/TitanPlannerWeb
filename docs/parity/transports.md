# Transports, MAVFTP and param.pck

Tests: `F` is `packages/core/test/ftp/mavftp.test.ts`, `K` is `packages/core/test/ftp/parampck.test.ts`, `S`, `T`, `U` and `W` are `serial`, `tcp`, `udp` and `websocket.test.ts` in `packages/transports/test`, and `SITL` is `sitl.sitl.test.ts` there, against ArduPilot 4.7. "None" means that nothing here proves it.

## MAVFTP: `MAVFtp.cs` -> `packages/core/src/ftp/`

| In Titan Planner | Where | Proof |
|---|---|---|
| Get a file: reset sessions, open, burst read, then fill the gaps with ReadFile | `mavftp.ts` getFile, burstReadFile | F "gets a file of ...", "fills in when a burst loses ..."; SITL "gives all its parameters", "TransfersFilesOverMavftp" |
| A burst that ends early is asked for again from where it stopped | burstReadFile | F "asks for the next burst ..." |
| Read without bursts; 80 bytes a request unless told otherwise | getFile `burst: false`, readFile | F "gets a file of ..."; SITL "gives all its parameters" |
| A short answer is the end of a file whose size was only an estimate (`@PARAM/param.pck`) | readFile, burstReadFile | F "finds the end of ..." |
| Upload: reset, create, write five pieces at a time, reset | uploadFile | F "uploads, replacing ...", "sends five pieces ..."; SITL "TransfersFilesOverMavftp" |
| Write to an open file at an offset | writeFile, writeFileAt | F "writes at an offset ..." |
| List: with times first, then without if the vehicle can't; skipped entries count in the offset | listDirectory | F "lists with modification times ...", "asks a vehicle without ...", "keeps skipped ..."; SITL "TransfersFilesOverMavftp" |
| Remove, recursive remove, make directory (one that exists is fine), rename, CRC32 | same names | F "directories and files"; SITL "makes and removes directories" |
| Truncate | truncateFile | None: ArduPilot's server does not have it |
| Tries: open 5 of 2 s, CRC 3 of 30 s, list and reset 5 of 1 s, the rest 30 of 1 s; progress starts the count again | `#exchange` | F "gives up on a silent vehicle ...", "MavFtpDownloadContinuesPastSixtySecondsWhileMakingProgress" |
| No free session: reset them and go on, unless the caller shares the server (cameras) | `resetOnNoSessions` | F "frees the sessions ...", "leaves other tools' sessions alone ..." |
| The session the vehicle gives is used for reading and closing | openFileRO, readFile, terminateSession | F "MavFtpDownloadTargetsCameraAndRejectsOversizedFilesBeforeReading" |
| Errors named by NAK code and errno | `protocol.ts`, `errno.ts` | F "says what the vehicle said", "stops at the vehicle's first refusal" |
| Cancel | `signal` | F "cancelling" |
| Lost, doubled and late packets | all | F "a bad link" |

Differences:

- A failure throws an `FtpError`. TP returns false, null or the part of the file it has.
- Cancel takes effect at once and has the vehicle close the file. TP notices at its next wait.
- A refusal that answers our request is final. TP tries again after some.
- Every answer is matched to its request. TP does so in some functions only.
- The first sequence number is random: ArduPilot repeats its last answer to a number it has just seen.
- An upload is done when every piece is acknowledged, and a lost last piece of a download is asked for. TP can finish without either.
- Jobs on one `MavFtp` take turns.
- File names are UTF-8 (TP: Latin-1). A path too long for a packet is refused (TP cuts it short).
- The speed shown for an upload is the file's, not the whole link's.

`parampck.cs` -> `packages/core/src/params/parampck.ts`: types, defaults, shared name prefixes and padding are proved by K and by SITL (over 1000 parameters for each vehicle). A file that is cut short or malformed gives `undefined`.

## Serial: `CommsSerialPort.cs`, `MainV2.cs` -> `packages/transports/src/serial.ts`, `ports.ts`

| In Titan Planner | Where | Proof |
|---|---|---|
| DTR and RTS on when open | start | S "never has RTS on without DTR ..." |
| Closing must not reset an ESP32 (`SerialLines`) | stop: RTS off before DTR | S the same; no ESP32 was tried |
| One second of quiet after opening | `settle` | S "lets a starting board settle ..." |
| `toggleDTR`, for "reset on connect" | toggleDTR | S "resets the board when asked to" |
| A write that stalls for 500 ms is lost, the link stays | send | S "loses what a stuck port ..." |
| Errors: no such port, in use, no permission | `#openError` | S "says why a port can't be opened" |
| An unplugged port ends the link | 'close' and 'error' of the port, and its device file each second | S "reports an unplugged port ...", "notices that the device file ..."; no real device was unplugged |
| Port list: by-id, ttyACM, ttyUSB, rfcomm, usb on Linux; COM names and the Bluetooth name fix on Windows | `ports.ts` | S "lists ..." with made-up systems |
| A port list that hangs: the last one after 2 s | systemPorts | None |

Difference: on macOS only `cu.*` is listed. TP lists `tty.*` as well, which wait for a carrier when opened.

## TCP: `CommsTCPSerial.cs` -> `tcp.ts`

| In Titan Planner | Where | Proof |
|---|---|---|
| Port 5760, no delay | constructor, `#connect` | T "has TP's default port" |
| Reconnect at once, then every 5 s; only if the first connection worked; off for vehicle links | `autoReconnect` | T "with autoReconnect ..." |
| What is written while it reconnects is dropped | `base.ts` write | T "with autoReconnect, connects again ..." |

Difference: without `autoReconnect` a lost connection is reported at once. TP's three tries on read are in a path that MAVLink links don't use.

## UDP: `CommsUdpSerial.cs`, `CommsUDPSerialConnect.cs` -> `udp.ts`

| In Titan Planner | Where | Proof |
|---|---|---|
| Listen: port 14550; open waits for the first packet and can be canceled | UdpTransport | U "waits for the first packet ...", "can be closed while it waits ..." |
| Answers go to every sender so far; one that is gone does no harm | send | U "answers everyone ...", "goes on when one of them has gone" |
| Client: always sends to its address, takes packets from anyone | UdpClientTransport | U "is open at once ..." |
| Client: broadcast | setBroadcast | U "may send to a broadcast address" (accepted; arrival not checked) |
| Client: multicast joins the group, again every 30 s | start | U "listens on the port itself ..."; packets sent to a group were not tried |

Differences: the first packet is passed on (TP drops it). A failure to join a multicast group is reported (TP hides it).

## WebSocket: `CommsWebSocket.cs` -> `websocket.ts`

| In Titan Planner | Where | Proof |
|---|---|---|
| Binary frames both ways, user and password in the URL | WebSocketTransport | W "carries binary frames ..." |
| socket.io: `2probe`, the session id, `40/MAVControl,` and `5`, byte 4 before each packet | `#text`, send | W "speaks to a socket.io server ..." |
| Cut off: one more try after 100 ms | `#connect` | W "connects once more ..." |

Difference: a connection that the server closes is reported. TP stops reading and says nothing.
