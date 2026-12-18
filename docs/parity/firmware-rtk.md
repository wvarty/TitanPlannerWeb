# RTK/GPS Inject

Rows P-SETUP-18, P-OUT-08, P-UP-05, the RTK part of P-FIX-05. Titan Planner (TP) files: `GCSViews/ConfigurationView/ConfigSerialInjectGPS.cs` and its `Layout`, `ExtLibs/Comms/CommsNTRIP.cs`, `ExtLibs/Utilities/{rtcm3,ubx_m8p,sbp,nmea}.cs`.

Tests: `core` is `packages/core/test/rtcm/rtcm.test.ts`, `host` is `packages/outputs/test/rtk.test.ts` (an NTRIP service, a TCP base and a u-blox receiver made up there), `sitl` is `apps/desktop/test/can-rtk.sitl.test.ts`, `e2e` is `apps/desktop/tests/rtk.spec.ts`. **No receiver, no real NTRIP service and no vehicle's GPS was tried**, so that a vehicle reaches RTK Fixed with these corrections is not proven. SITL can't show it: its simulated GPS ignores what is injected.

| TP | Ours | Proof |
|---|---|---|
| Sources: serial port, UDP Host, UDP Client, TCP Client, NTRIP | `core/src/api/rtk.ts`, `outputs/src/rtk.ts` | host (NTRIP, TCP, serial); UDP not proven |
| A serial port first gets the CAN adapter's opening (`\r\r\r`, `S8`, `O`) | the same | not proven |
| RTCM 3, SBP, u-blox, NMEA and CAN adapters taken apart; the unknown is passed on as it comes | `rtcm/corrections.ts` | core, except SBP and CAN |
| `GPS_RTCM_DATA` in up to 4 parts of 180 bytes, flags and message number; once for a link | `rtcmFragments`, `#inject` | core; host; sitl: what an NTRIP service sends reaches ArduPilot's CAN GPS whole (a 1005, and an MSM7 of more than 360 bytes) |
| Satellites and signal strength of RTCM 1002 to 1012 and MSM; the base from 1005 and 1006 | `rtcm3.ts` | core (the standard's 1005 example; MSM7); other messages not proven |
| The base on the map | `state.Base` | host (the state) |
| NTRIP 1.0 and 2.0, user and password in the address, GGA every 30 s from the vehicle or home (P-UP-05) | `ntrip.ts` | core; host |
| u-blox: settings at every speed, survey or fixed position, MSM4 or MSM7 | `ubx.ts` | host, with a simulated receiver |
| Septentrio, Unicore | `receivers.ts` | not proven |
| Survey Again forgets the saved position (P-FIX-05) | `Rtk.tsx`, `rtk.survey` | not proven |
| Saved positions, `baseposlist.xml`, the setting `base_pos`, always with a decimal point (P-FIX-05) | `positions.ts` | core; e2e |
| NTRIP doesn't change the serial port's speed (P-FIX-05) | it has none | by design |
| Everything received is kept as `.gpsbase` in the log folder | `#openLog` | host |
| Opened again after 10 s of silence | ports and TCP | host |
| `-rtk` on the command line | `start.ts` | not proven |

## Different from TP

- A lost NTRIP connection is tried again every 10 s. TP tries three times, and only when it next has a position to send.
- A wrong user name or password ends it, with the reason. A mount point that isn't there is answered with the ones there are.
- The port of a connected vehicle is refused.
- "Inject MSG Type" is gone, as in TP's own new page: `GPS_INJECT_DATA` is not sent.
- A message of more than 720 bytes doesn't fit in MAVLink. TP drops it silently; the page counts them.
- The receivers' documents were not at hand; their commands are TP's.
