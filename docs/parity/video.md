# Video, cameras and gimbals

Sources read: `Controls/FlightPlannerVideoOptions.cs`, `ExtLibs/Utilities/{GStreamer,CaptureMJPEG,AutoConnect,ZeroConf,AviWriter}.cs`, `ExtLibs/Controls/HUD.cs`, `ExtLibs/ArduPilot/Mavlink/{CameraProtocol,GimbalManagerProtocol}.cs`, `Controls/{GimbalVideoControl,GimbalControlSettingsForm,VideoStreamSelector,CameraCustomSettingsForm,Video,OSDVideo}.cs`, `GCSViews/FlightData.cs`.

Ours: `packages/core/src/camera`, `core/src/host/camera.ts`, `core/src/api/{camera,services-video}.ts`, `packages/services/src/video`, `packages/ui/src/video`, `packages/ui/src/fly/video`. The transport and the measurements: the ADR "Video without GStreamer".

Tests. **U** `packages/services/test/video`, `packages/core/test/camera`, `packages/core/test/host/camera.test.ts`. **S** `packages/transports/test/camera.sitl.test.ts` (ArduPilot's own mount and shutter). **E** `apps/desktop/tests/video.spec.ts` (the real app, streams from ffmpeg). **G** tried by hand against GStreamer's RTSP server.

| Row | What | Proof |
|---|---|---|
| P-VID-01 | Capture devices, their formats, Refresh, remembered | E with Chromium's made-up camera. A real camera: not proven |
| P-VID-02 | RTSP over UDP, then TCP; Basic and Digest; begun anew after it broke off | U with a small server; G with H.264, H.265, JPEG and Digest. `rtsps`: not proven |
| P-VID-03, 08, 09 | HereLink button with `herelinkip`; HereLink entries under Others, and SITL (`rtsp://127.0.0.1:8554/video`) where TP has SkyViper, by the maintainer (F-108): SkyViper stays in the AutoConnect list | U (addresses). The devices: not proven |
| P-VID-04 | MJPEG, tried again each second, Stop at any time | U, E |
| P-VID-05 | Typed pipeline; its errors shown | U, E with `videotestsrc` on macOS. Finding GStreamer on Windows: not proven |
| P-VID-06, 07 | UDP 5000, 5100, 5600, 5601 begin with their first packet, once | U (one port, and the list); H.264 and H.265 E |
| P-VID-10 | Streams that cameras report, the selector, Ctrl+Z | U; E with a made-up camera (stream, Ctrl+Z). The selector window: not proven |
| P-VID-11 | Announced RTSP servers under Others | not proven |
| P-VID-12 | Gimbal video: on the map large or small, swapped, popped out; keys, mouse, menu, shortcuts | U, E. Pop out: not proven |
| P-VID-12 | Custom Settings from the camera's definition | U: TP's CameraSettingsTests under their names, and the host. The window, and a download by MAVFTP: not proven |
| P-VID-13 | What only the old paths reached: OSD Video, VLC Stream | E (OSD Video). VLC Stream's prompt: not proven |
| P-VID-20, 21 | Video behind the HUD; marks off and on by Alt+H and the tick | E |
| P-VID-22 | OSD color, TP's `hudcolor` | looked at (default only) |
| P-VID-23 | Record the HUD, Open Folder | E: the film read back with ffprobe. Open Folder's press: not proven |
| P-VID-24 | One source, states, remembered, quick starts and stops | U, E |
| P-VID-25 | `hudPictures()` in `ui/src/video/recording.ts` gives the web server its pictures | E: outputs.sitl.spec |
| P-VID-26 | The HUD over the 3D map | see map3d.md |
| P-CORE-15 | Camera and gimbal protocols | U, S: found, pointed down, moved by rates and stopped, neutral, picture taken. Tracking, zoom, recording: U only |

New here: HLS, MPEG-TS and bare H.264 by address (`udp://:5600` takes whatever comes), Save Picture.

## The Video tab

As `Controls/FlightPlannerVideoOptions.cs` lays it out and says it (`ui/src/fly/video/{index.tsx,status.ts,video.css}`):

- Across the top, how the video is, with a dot in its state's color (gray, amber, green with a ring, red), and Start in green or
  Stop in red (StatusIndicator, StartStopButton). Its words are TP's UpdateStatus and PlayingState: "No video started", why nothing
  plays, "RTSP stream · connecting…", "· no video for 4 s", "· 1280 × 720". Ours beside them: "· <why> · trying again" while a
  stream that broke off is taken up again. Only a stream with pictures coming is green.
- **Video Source**: Source (TP's four, as `video_source` keeps them), then the chosen one's rows: Device with Refresh and Format,
  URL with HereLink, URL, or Pipeline, which starts as TP's DefaultPipeline. HereLink writes the address and no more
  (BtnHereLink_Click); Start plays it. Ours in the row: Others.
- **Display** and **Recording** side by side where two of 350 px fit, else one under the other (LayoutBoxes): HUD Overlay with its
  key and OSD Color; Record HUD in green or Stop Recording in red, Open Folder, and what it does under them. Ours: Save Picture,
  while there is a picture.

Unit: `packages/ui/test/video-status.test.ts`. The app's test of the tab (`video.spec.ts`) needs ffmpeg and was changed to these
controls without being run where it was written.

## Faults of this app's own, fixed

- **A stream that broke off and came back was never shown again.** The services forgot the picture's size when a stream broke off,
  a window says a size once, and the HUD shows the video only while the size is known: so after any reconnection the stream
  played unseen, and the tab said "connecting…" for good. The size is kept now (`services/src/video/index.ts`), and a window says
  it again after its picture was cleared (`ui/src/video/player.ts`). `rtsp.test.ts` "takes a stream up again that broke off ...".
- **An RTSP stream that went silent while its server still answered was never taken up again**: only a closed connection began a
  new session. After five seconds without a packet (rtspsrc's default `timeout`) the session is given up and begun anew, every
  two seconds, until Stop (`services/src/video/rtsp.ts` DEAD). `rtsp.test.ts` "... that went silent while its server still answers".

## Bugs in TP fixed here
- `GimbalVideoControl.cs`: the place of the mouse is computed with whole-number division, so that it is off beside bars.
- `GimbalVideoControl.cs` HandleHeldKeys: keys held while the window loses focus turn the gimbal on; they are released.
- `CameraProtocol.cs`: points on either axis of the picture are taken for its middle; the field of view is compared with NaN.
- `GimbalManagerProtocol.cs`: messages of all systems go into one gimbal; commands go to the selected component, not to the manager that answered.
- TP looks for a camera only at the autopilot's component, and misses one with an id of its own.
- `CaptureMJPEG.cs`: a part without Content-Length, and a quoted boundary.
- A gimbal's stop is repeated until it is acknowledged; a start is sent once.

## Not ported
- GStreamer's download: it can't be verified. An installed one is found, or its path typed.
- AVI recordings: MP4 or WebM.
- OSD Video reads what Chromium plays (MP4, WebM), not AVI or MPEG, which it says; it runs at the film's speed, without sound, and writes to the log folder.
- VLC itself: its tool plays behind the HUD.
- The size buttons of `Controls/Video.cs` for MJPEG over announced RTSP: the server's default size is used.
- The dot on the map for the mouse in the picture shows only while the video is on the map, not from the popped out window.
