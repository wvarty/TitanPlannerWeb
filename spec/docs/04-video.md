# 04. Video

**Requirement: every video input Titan Planner accepts plays in Titan Planner Next**, with the same controls, in the HUD, in the Video tab, in the gimbal window and under the 3D map's overlay.

## Inputs

| ID | Input | TP source | TP behaviour |
|---|---|---|---|
| P-VID-01 | Capture device (webcam, USB capture card, analogue receiver dongle) | `Controls/FlightPlannerVideoOptions.cs` (`Source.Camera`), `WebCamService`, DirectShow | Devices and their formats are read in the background, each device opened once, so the tab opens without a pause. Choose device and format. A device another program holds fails with a message, not a crash. |
| P-VID-02 | RTSP stream | same file (`Source.Rtsp`), `ExtLibs/Utilities/GStreamer.cs` | The URL plays as entered. Pipeline: `rtspsrc location={0} udp-reconnect=1 timeout=0 do-retransmission=false ! application/x-rtp ! decodebin3 ! queue max-size-buffers=1 leaky=2 ! videoconvert ! video/x-raw,format=BGRA ! appsink name=outsink sync=false` |
| P-VID-03 | HereLink preset | same file | `rtsp://{ip}:8554/fpv_stream`, default IP 192.168.43.1, setting key `herelinkip` |
| P-VID-04 | MJPEG over HTTP | `ExtLibs/Utilities/CaptureMJPEG.cs` (`Source.Mjpeg`) | Multipart JPEG stream. An unreachable stream is retried once a second. Stopped stays stopped, even if stopped while connecting. |
| P-VID-05 | Raw GStreamer pipeline | `Source.Pipeline`, `ExtLibs/Utilities/GStreamer.cs`, `Utilities/GStreamerUI.cs` | Any pipeline the user types that ends in an appsink named `outsink` producing BGRA |
| P-VID-06 | UDP H.264 (RTP) on ports 5000, 5100, 5600 | `ExtLibs/Utilities/AutoConnect.cs` video entries | `udpsrc port=… ! application/x-rtp,…encoding-name=H264 ! decodebin3 ! … appsink`. Auto-starts when packets arrive, if the entry is enabled. |
| P-VID-07 | UDP H.265 (RTP) on port 5601 | same | As above with `encoding-name=H265` |
| P-VID-08 | SkyViper | same | `rtsp://192.168.99.1/media/stream2` |
| P-VID-09 | HereLink Wi-Fi and HereLink ground station | same | `rtsp://192.168.43.1:8554/fpv_stream`, `rtsp://192.168.0.10:8554/H264Video` |
| P-VID-10 | MAVLink camera streams | `ExtLibs/ArduPilot/Mavlink/CameraProtocol.cs` (`GStreamerPipeline(VIDEO_STREAM_INFORMATION)`), `Controls/VideoStreamSelector.cs` | The vehicle's cameras advertise stream URIs; TP builds a pipeline for `rtsp://`, `udp://` and `gst://` forms. Ctrl+Z asks the camera for its information and starts its stream. The selector lists the streams. |
| P-VID-11 | Zero-configuration RTSP | `ExtLibs/Utilities/ZeroConf.cs` (`_rtsp._udp`) | Discovered streams offered |
| P-VID-12 | Gimbal video window | `Controls/GimbalVideoControl.cs`, `GimbalControlSettingsForm.cs`, `CameraCustomSettingsForm.cs` | Video with gimbal control by mouse and keys; menu: Video Stream, Retract, Neutral, Point Down, Point Home, Yaw Lock, Take Picture, Start and Stop Recording, Shortcuts, Custom Settings |
| P-VID-13 | LibVLC and legacy paths | `ExtLibs/Utilities/vlcrender.cs`, `Controls/Video.cs`, `Controls/OSDVideo.cs` | Read to learn whether any input reaches the user only through these. Anything a user can reach must still work. |

Read `AutoConnect.cs` for the exact default pipelines and which are enabled by default. Copy the strings.

## Outputs and controls

| ID | Feature | TP source | Behaviour |
|---|---|---|---|
| P-VID-20 | Video as the HUD's background | `ExtLibs/Controls/HUD.cs` (`bgimage`) | The HUD draws its symbology over the video |
| P-VID-21 | HUD Overlay on or off | Video tab; Alt+H | With the overlay off the video shows clean |
| P-VID-22 | OSD colour | Video tab | Colour of the HUD symbology over video |
| P-VID-23 | Record the HUD with its video | `ExtLibs/Utilities/AviWriter.cs`; Video tab "Record HUD", "Open Folder" | Records to the log folder. Container is decision D-07. |
| P-VID-24 | One source at a time, one Start/Stop button, a status indicator | Video tab | States: stopped, connecting, playing with its size, no video. Source and settings remembered between launches. |
| P-VID-25 | HUD image over HTTP | `Utilities/httpserver.cs` | The built-in server serves the current HUD frame |
| P-VID-26 | HUD over the 3D map | 3D map settings "HUD Overlay" | The FLY HUD without sky and ground, drawn over the 3D view |

Mock: `FlyVideo` (the Video tab), `Main` (HUD).

## Design

Three paths, chosen per input, behind one `VideoSource` interface in `packages/services/video`:

```ts
interface VideoSource {
  start(): Promise<void>
  stop(): Promise<void>
  readonly onState: Event<'stopped' | 'connecting' | { playing: { width: number; height: number } } | 'noVideo' | { error: string }>
  readonly onFrame: Event<VideoFramePacket>   // delivered to the renderer over a dedicated MessagePort
}
```

### Path A: GStreamer (RTSP, UDP RTP, raw pipelines, MAVLink camera streams)

TP runs GStreamer in-process through native calls and pulls BGRA frames from an appsink (`ExtLibs/Utilities/GStreamer.cs`). It downloads GStreamer 1.14.4 for Windows on demand from `firmware.ardupilot.org`.

Do the equivalent in a **video utility process**, never in the renderer:

1. **Preferred: bind to GStreamer directly from Node** through an FFI or N-API binding, porting `GStreamer.cs` call for call (`gst_parse_launch`, set state, pull samples from `outsink`, bus messages for errors and end of stream). The user's pipeline string is used unchanged.
2. **Fallback: run `gst-launch-1.0` as a child process**, rewriting the pipeline's tail to a fixed raw format and reading frames from a pipe or local socket.

Frames go to the renderer as transferable buffers and are drawn as a WebGL texture (or a `VideoFrame`) under the HUD canvas. Keep one frame of buffering at most; drop late frames. TP's pipelines already use `queue max-size-buffers=1 leaky=2` and `sync=false` for this reason.

Raw frames are chosen over handing the stream to Chromium's own decoder because the requirement includes arbitrary user pipelines and H.265, and Chromium's H.265 support depends on the machine. If a spike shows raw-frame transfer cannot hold 1080p at 30 frames a second with acceptable CPU on the target laptops, add an optimisation for H.264 only (for example GStreamer `webrtcbin` to a `<video>` element), keeping the raw path for everything else.

**Phase 0 spike (blocking):** prove Path A on Windows, macOS and Linux with: an RTSP H.264 stream, a UDP RTP H.265 stream on 5601, and a typed pipeline using `videotestsrc`. Measure glass-to-glass latency and CPU. Record the result in an ADR. Pass marks: latency no worse than TP on the same machine and stream; 1080p30 without dropped frames on a mid-range laptop.

**Getting GStreamer onto the machine** is decision D-08: bundle it, download on first use as TP does, or require a system install on Linux and macOS.

### Path B: Chromium media capture (capture devices)

Use `navigator.mediaDevices.enumerateDevices()` and `getUserMedia()` for webcams and capture cards. This covers Windows, macOS and Linux without GStreamer, and gives the device list and formats TP's tab shows. Request camera permission through Electron's permission handlers; on macOS add the camera usage description to the app's `Info.plist`. Enumerate in the background so the tab opens at once.

If a capture device TP supports does not appear through Chromium, fall back to a GStreamer source element for that platform (`ksvideosrc` or `mfvideosrc`, `avfvideosrc`, `v4l2src`).

### Path C: MJPEG in TypeScript

Port `CaptureMJPEG.cs`: an HTTP client that splits the multipart stream on its boundary and decodes each JPEG with `createImageBitmap`. Retry once a second while unreachable. Honour stop at any moment, including mid-connect.

### Start, stop and state

Port the state machine from `FlightPlannerVideoOptions.cs`, including the fork's fix: a stopped source stays stopped even if a connect was in flight. One source at a time. Starting a new source stops the old one first.

### Recording

Composite video and HUD on one canvas, capture with `canvas.captureStream()` and `MediaRecorder`, write through the main process to the log folder. TP writes AVI; see D-07.

### The gimbal window

A pop-out window with the video and the controls in P-VID-12. Mouse drag and keys send gimbal manager commands (`GimbalManagerProtocol.cs`); the shortcuts are editable (`GimbalControlSettingsForm.cs`); custom camera settings come from the camera definition XML (`CameraDefinition.cs`, `CameraSettingsSession.cs`).

## Tests

| What | How |
|---|---|
| Pipelines | In CI, GStreamer test sources publishing RTSP (a test RTSP server), RTP H.264 on 5600 and H.265 on 5601, and an MJPEG HTTP server; the app starts each source and a test reads back frames and checks a known moving pattern |
| Start and stop | Rapid start, stop, start; stop during connect; unreachable source; source dropping mid-stream; a device already in use |
| Camera protocol | A simulated camera component publishing `VIDEO_STREAM_INFORMATION`; check the built pipeline string equals TP's for the same message (port TP's unit tests if present in `MissionPlannerTests`) |
| Recording | Record ten seconds; the file opens and has video with the HUD |
| Hardware | Checklist: a HereLink, a SIYI or similar IP camera over RTSP, an analogue capture dongle, a UVC webcam, a MAVLink camera |
