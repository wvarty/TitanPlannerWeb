# The fixes that must not come back

The lines P-FIX and P-UP of `spec/docs/07-parity-matrix.md`, each with what would fail if its fault returned, why it does not apply here, or why it is not proven. Everything named was run on 2026-12-18.

How to run: `corepack pnpm exec vitest run --project unit <file>`, `--project sitl` for `*.sitl.test.ts`, and `corepack pnpm --filter @tgcs/desktop test:e2e tests/<file>` for `apps/desktop/tests`.

| ID | Proof |
|---|---|
| P-FIX-01 | `packages/core/test/tuning/tuning.test.ts` scales the older of two parameters that changed units; takes the other axis along while they are locked; `apps/desktop/test/config-pages.sitl.test.ts` every row of the tuning page is written, read back, and put back; `apps/desktop/tests/config-pages.sitl.spec.ts` a copter: tuned, fenced, and its files. a rover uses the same page, but no test writes to a rover |
| P-FIX-02 | `apps/desktop/tests/fixes.spec.ts` P-FIX-02: a number keeps its step when its page opens again, and goes back to what the vehicle has |
| P-FIX-03 | `packages/core/test/tuning/tuning.test.ts` has a servo's limits on the output it is on; `apps/desktop/tests/setup-optional.spec.ts` opening every page writes nothing and sends no command; `packages/ui/test/setup-optional.test.ts` only one has the function afterwards, and nothing is written for what is so already |
| P-FIX-04 | `packages/core/test/state/handlers.test.ts` DISTANCE_SENSOR: the first that faces down is the altitude, RANGEFINDER before them all; `packages/ui/test/setup-optional.test.ts` an OSD needs 2 Hz of each stream; faster ones are left alone |
| P-FIX-05 | `packages/core/test/sik/radio.test.ts` keeps a value that is in none of its lists, and one whose name has a "/" in a file; `apps/desktop/tests/rtk.spec.ts` connects to an NTRIP service, shows what comes in, and saves the base; `packages/core/test/rtcm/rtcm.test.ts` keeps base positions in the file Titan Planner has. an NTRIP source has no serial speed here to overwrite |
| P-FIX-06 | `packages/core/test/logs/fft.test.ts` all of it; `packages/core/test/host/joystick.test.ts` a button does its function once, and what came of it is told |
| P-FIX-07 | `apps/desktop/tests/dronecan.sitl.spec.ts` works the nodes of the bus of a vehicle: parameters, firmware, files, and one that falls silent; `packages/outputs/test/dronecan.test.ts` says when nothing there speaks SLCAN, and is canceled. not proven: that a right-click menu goes to the node under the pointer |
| P-FIX-08 | `packages/core/test/outputs/sentences.test.ts` writes what TP does; `packages/outputs/test/streams.test.ts` sends NMEA at its pace until it is stopped; Moving Base opens another kind of connection after a TCP server was used |
| P-FIX-09 | `apps/desktop/tests/fixes.spec.ts` P-FIX-09: a held heading goes round with the lines; `packages/core/test/grid/settings.test.ts` a survey’s settings come back, altitude and speed by way of the display’s units; Simple Grid’s come back, and a large area starts with lines a tenth of its side apart; `packages/services/test/geotag/geotag.test.ts` the altitudes: the GPS’s, above sea level, or above home over a height. the heading of a survey from a file stayed where it was: fixed |
| P-FIX-10 | `packages/core/test/map3d/scene.test.ts` P-FIX-10: keeps its length when the limit changes as it grows, and through a move of the origin |
| P-FIX-11 | `packages/core/test/link/link.test.ts` cancels, and reports a port that will not open; `packages/core/test/host/params.test.ts` stops when it is canceled, and when the link goes |
| P-FIX-12 | doesn't apply: a fault of the OpenGL glyph cache; the HUD here draws its text with the canvas |
| P-FIX-13 | `packages/services/test/elevation.test.ts` SITL’s home is at the height of the ground there, and at 10 m where that isn’t known |
| P-FIX-14 | `packages/ui/test/messages.test.ts` KeepsUpdatingOnceTheSourceIsFull; ScrolledUpTheSameMessagesStayInView; `apps/desktop/tests/fixes.spec.ts` P-FIX-14: the messages are cleared from the menu of a right-click |
| P-FIX-15 | `packages/core/test/state/handlers.test.ts` batteries 2 to 9; `packages/core/test/setup/pages.test.ts` finds battery 2’s own pins, factors and capacity, and its amps per volt where current firmware has it |
| P-FIX-16 | `apps/desktop/tests/setup-mandatory.spec.ts` opening every page writes nothing and sends no command; `apps/desktop/tests/setup-optional.spec.ts` opening every page writes nothing and sends no command |
| P-FIX-17 | `packages/core/test/setup/motor-frame.test.ts` are found on outputs 17 to 32, motors 9 to 12 by functions of their own; have a function each |
| P-FIX-18 | `packages/ui/test/actions.test.ts` starts at the vehicle's own speed, in m/s; `apps/desktop/tests/actions.sitl.spec.ts` a copter is flown from the Actions tab, and its log is played afterwards |
| P-FIX-19 | `apps/desktop/tests/fixes.spec.ts` P-FIX-19: the ADSB page has every setting of the receiver and of avoidance; `packages/core/test/setup/host.test.ts` saves a flight ID in a transponder and reads it back |
| P-FIX-20 | `packages/core/test/state/handlers.test.ts` shows the latest reading, not one blended with those before |
| P-FIX-21 | `apps/desktop/test/logging.test.ts` starts a new file every 10 MB and stays under 100 MB in all; a log over the limit goes and one within it stays; `packages/services/test/elevation.test.ts` looks in SRTM1, then in the SRTM3 folders, and unpacks the cell. GStreamer is not downloaded here |
| P-FIX-22 | `packages/ui/test/after-connect.test.ts` the rally points and the fence are read one after the other, after the connect, where the vehicle has any: TP MainV2.cs ReadRallyAndFence; they are read by what the link host has of the vehicle: this window gets its parameters only a moment after the connect; rally points further apart than RALLY_LIMIT_KM are warned of |
| P-FIX-23 | `packages/core/test/link/link.test.ts` home, the mission, the fence and the rally points are read at the same time, each its own; HomeIsNotARallyPointOfItsNumber, ACountIsItsOwnLists |
| P-FIX-24 | `packages/core/test/link/link.test.ts` uses the INT messages with ArduPilot even before it has told its capabilities, and acknowledges nothing of its own upload |
| P-FIX-25 | `packages/core/test/state/update.test.ts` counts the distance while armed and moving |
| P-FIX-26 | doesn't apply: GDI+ and WinForms |
| P-FIX-27 | `packages/services/test/ssh-logs.test.ts` all of it; `packages/services/test/ssh-shell.test.ts` all of it. SSH.NET itself does not apply: another library |
| P-FIX-28 | `packages/core/test/outputs/tfr.test.ts` all of it; `packages/outputs/test/traffic.test.ts` keeps the FAA’s notices, and asks for each one’s times once |
| P-FIX-29 | `packages/services/test/log-service.test.ts` lists each log once, the damaged ones as such, and reads them once |
| P-FIX-30 | `packages/core/test/mission/flight.test.ts` MissionSegmentizerTests |
| P-FIX-31 | `packages/core/test/mission/flight.test.ts` MissionProgressTests |
| P-FIX-32 | `packages/core/test/mission/flight.test.ts` AnRoiThatIsCanceledIsNowhere; have the leg from the point before, but for an ROI |
| P-FIX-33 | `apps/desktop/tests/fixes.spec.ts` P-FIX-33: the style editor asks before it drops changes; `packages/core/test/mission/flight.test.ts` ASavedStyleComesBack |
| P-FIX-34 | `packages/core/test/logs/summary.test.ts` ItsTrackAndHomeStartAtTheGpsFix; `packages/ui/test/log-browse.test.ts` all of it |
| P-FIX-35 | `apps/desktop/test/linkhost.sitl.test.ts` takes off, flies to a point in Guided and takes a new altitude |
| P-FIX-36 | `packages/outputs/test/traffic.test.ts` asks a web service around the vehicle, says who it is, and waits when it is told to; `packages/core/test/outputs/adsb.test.ts` are asked at the pace they allow |
| P-FIX-37 | `packages/services/test/elevation.test.ts` SRTM downloads |
| P-FIX-38 | `apps/desktop/tests/fixes.spec.ts` P-FIX-38: the RCx_OPTION lists of Flight Modes are there when it opens; `apps/desktop/tests/params.spec.ts` 3000 parameters scroll and are searched without a stall |
| P-FIX-39 | `apps/desktop/tests/fixes.spec.ts` P-FIX-39: one that another program holds says so, and the app goes on. with a refusal made up in the page: no test has two programs at one camera |
| P-FIX-40 | `apps/desktop/tests/fixes.spec.ts` P-FIX-40: a dashboard item changes at once by its menu, and the panel stays in its tab; `packages/ui/test/dashboard.test.ts` starts as DefaultQuickViewSettings.csv has it |
| P-FIX-41 | `packages/core/test/map3d/scene.test.ts` P-FIX-41: the bearing line goes to the waypoint the vehicle flies to; `apps/desktop/tests/fixes.spec.ts` P-FIX-41: PLAN’s map is where FLY’s was |
| P-FIX-42 | `packages/core/test/mission/survey.test.ts` all of it. its footprint tests |
| P-FIX-43 | `packages/outputs/test/scripts.test.ts` abort is a no-op when nothing runs |
| P-FIX-44 | `apps/desktop/tests/connections.spec.ts` a Bluetooth radio is found, chosen and flown through. with a made-up radio |
| P-FIX-45 | `packages/core/test/params/choices.test.ts` shows the option a REAL32 stands for, not the one below: 29 is Landing Gear, 28 Gripper |
| P-FIX-46 | `packages/services/test/firmware.test.ts` all of it; `apps/desktop/tests/packaged.spec.ts` runs from its package, with its native parts and its files. the macOS package; the Windows installer was not started |
| P-FIX-47 | doesn't apply: Visual Studio and dotnet |
| P-UP-01 | `packages/core/test/mavlink/codec.test.ts` Sysid32Tests (P-CORE-03); `packages/core/test/link/link.test.ts` Sysid32Tests on a link |
| P-UP-02 | `apps/desktop/tests/plugins.spec.ts` all of it |
| P-UP-03 | `packages/core/test/ftp/mavftp.test.ts` removes a directory with everything in it; lists with modification times where the vehicle has them. the Dokan drive does not apply: a .NET driver library |
| P-UP-04 | `packages/outputs/test/web.test.ts` all of it |
| P-UP-05 | `packages/core/test/rtcm/rtcm.test.ts` takes the position of the vehicle as it is now, once it has a fix; `packages/outputs/test/rtk.test.ts` tells an NTRIP service where the vehicle is now, not where home is, once it has a fix |
| P-UP-06 | not proven: the Linux packages (AppImage, deb) are built, but were never started on Linux. The macOS package passes `apps/desktop/tests/packaged.spec.ts` |
| P-UP-07 | `packages/core/test/mission/flight.test.ts` MissionSegmentizerTests. theming of WinForms does not apply |
| P-UP-08 | `packages/core/test/locale.test.ts` no source changes the case of a name by the language of the computer; a .BIN is the binary log a .bin is |
| P-UP-09 | `packages/core/test/link/link.test.ts` counts gaps, and takes back a packet that was only late |
| P-UP-10 | `packages/core/test/propagation.test.ts` ends where a hill hides the vehicle, farther out the higher it is |
| P-UP-11 | `packages/core/test/link/link.test.ts` uses the INT messages with ArduPilot even before it has told its capabilities, and acknowledges nothing of its own upload |
| P-UP-12 | `apps/desktop/tests/fixes.spec.ts` P-UP-12: Ctrl-click and Ctrl-drag do nothing on the Fence and Rally tabs |
| P-UP-13 | `apps/desktop/tests/fixes.spec.ts` P-UP-13: only writing a mission sets the radii |
| P-UP-14 | `packages/core/test/firmware/manifest.test.ts` FirmwareFilterTests |
| P-UP-15 | `packages/outputs/test/streams.test.ts` feeds several at once, and lets only those control that may |
| P-UP-16 | `packages/core/test/poi/poi.test.ts` P-UP-16: loading twice, or a file with duplicates, adds nothing twice; `apps/desktop/test/settings.test.ts` a file that can not be read is kept, so that the POIs in it are not written over |
| P-UP-17 | `packages/core/test/link/link.test.ts` playback selects the vehicle, not the ground station that recorded it; `apps/desktop/tests/fixes.spec.ts` P-UP-17: home’s altitude is in the units of the display |
| P-UP-18 | `packages/transports/test/serial.test.ts` goes on without the system's list when a driver holds it up; lists what else there is when the system's list fails, as it can with a bad Bluetooth driver; lists Windows ports by their device's name. the signed driver does not apply |
| P-UP-19 | doesn't apply: .NET |
| P-UP-20 | `apps/desktop/tests/fixes.spec.ts` P-UP-20: a fence circle goes around home; `packages/core/test/mission/editor.test.ts` verifies the ticked rows' heights |
| P-UP-21 | `packages/core/test/state/statustext.test.ts` StatusTextChunkTests |
| P-UP-22 | `packages/core/test/camera/settings.test.ts` all of it; `packages/ui/test/photos.test.ts` all of it; `apps/desktop/tests/video.spec.ts` the gimbal’s video plays the camera’s stream and commands by key, mouse and menu |
| P-UP-23 | `packages/core/test/state/handlers.test.ts` ESTIMATOR_STATUS counts only without EKF_STATUS_REPORT |
| P-UP-24 | `packages/outputs/test/streams.test.ts` StopSendsTheEndingsWhenTheTransportIsFine |
| P-UP-25 | `packages/ui/test/components.test.ts` takes a comma as the decimal point, and as what parts the thousands of a whole number: TP DecimalInput.cs, NumberCell; `packages/core/test/tuning/tuning.test.ts` scales the older of two parameters that changed units. number fields refused a comma: fixed. Dialogs that ask for one number still refuse it, in words |
| P-UP-26 | `packages/outputs/test/signing.test.ts` all of it; `packages/ui/test/components.test.ts` a window shows what a vehicle says as text, never as a link or markup: TP LinkMarkupTests |
| P-UP-27 | `apps/desktop/tests/fixes.spec.ts` P-UP-27: two fingers zoom the map. GDAL, IronPython and Roslyn do not apply |
