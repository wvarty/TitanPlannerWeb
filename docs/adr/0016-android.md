# 0016: The Android app

`apps/mobile` is the page of `apps/web` (0015) in Capacitor's WebView, with native parts for what a WebView lacks.

- **Capacitor 9.2.1** (`@capacitor/core`, `android`, `cli`), MIT, maintained by Ionic. Its command line needs Node 24. Android 8 (API 26) and later.
- **usb-serial-for-android 3.12.0** (`com.github.mik3y`), MIT, from jitpack.io, where alone it is published. It knows CP210x, CH34x, FTDI, PL2303 and
  CDC-ACM.
- USB serial, UDP and TCP are one plugin of our own, `NativeLinksPlugin.java`. It carries bytes and has no MAVLink. The page opens a line as it opens a
  Bluetooth radio (0005) and passes its bytes to the link host, as a transport of the kind `native`.
- `LinkService.java` is a foreground service of the type `connectedDevice`, there while a link is open. It sends nothing: the heartbeats are the link
  host's, and stop with the app, which is what the aircraft's ground station failsafe is for.
- `Relay.java` answers `/relay/<host>/`, for the same servers as `apps/web/scripts/relay.ts`. A test compares the lists.
- Only a port with the USB ids of a module is sent heartbeats to find its speed.

Building needs a JDK 21 and the Android SDK: `corepack pnpm --filter @tgcs/mobile apk`.
