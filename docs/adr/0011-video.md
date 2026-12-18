# Video without GStreamer

**Decision.** The services process receives streams itself: RTP (H.264, H.265, JPEG), RTSP, MPEG-TS, bare H.264 or H.265 over TCP, MJPEG and HLS. It puts the packets into pictures and sends them, still encoded, over the windows' RPC port. Each window decodes with WebCodecs (`createImageBitmap` for JPEG, `getUserMedia` for capture devices) and draws on a canvas under the HUD. Only a typed pipeline that does more than receive needs GStreamer: an installed `gst-launch-1.0` runs it, with the `appsink name=outsink` replaced by `y4menc ! tcpclientsink` to a local port.

**Why.** It works on a fresh macOS, Windows or Linux with nothing to install, no native module and no license question, and the GPU decodes. The spec's path A (GStreamer for everything) would have needed D-08 first.

**Measured** on an Apple silicon Mac, 1080p at 30 pictures a second, 8 Mbit/s, in the real app (`apps/desktop/tests/video.spec.ts`, which prints it):

| | |
|---|---|
| Last packet of a picture to the canvas | 1 ms median, 6 to 13 ms at worst |
| Picture made, encoded by x264 without look-ahead, sent by RTP, drawn | 6 to 8 ms median |
| Pictures shown | 29 of the 30 a second the test makes |
| CPU, in percent of one core | window 6, GPU process 8, services 1 to 2 |

Not measured: Windows, Linux, a radio link, the display's own delay, and TP on the same machine.

**Order of pictures.** A camera that leaves out `bitstream_restriction` makes decoders hold pictures back: 138 ms here. `packages/services/src/video/sps.ts` adds "no reordering" to such a stream, until a B slice is seen.

**GStreamer is not downloaded.** TP fetches `gstreamer-1.0-x86_64-1.14.4.zip` (2018) with no checksum or signature to verify. The Video tab says what is missing instead, and which streams play without it.

**Recording** is MP4 (H.264) where the system can encode it, else WebM, by `MediaRecorder`, written a second at a time. TP wrote MJPEG AVI.

**Limits.** A stream that never sends an IDR picture (intra refresh only) can't start, for WebCodecs demands one. H.265 needs a decoder in the system. HLS in MP4 segments is refused with the reason. No dependency was added.
