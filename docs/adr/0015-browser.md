# 0015. The same app in a browser

Status: accepted, 2026-12-18.

`apps/web` runs the app as a page in Chrome or Edge. The interface is the same one; it sees by the user agent whether it is in Electron (`packages/ui/src/stores/browser.ts`) and leaves out what a browser can't do.

**The same code behind it.** The link host and the services run unchanged, each in a web worker. They are written for Node, so the build gives them `apps/web/src/shims` in place of Node's modules and the native packages: serial ports are Web Serial, `ws` is the browser's WebSocket, `usb` is WebUSB, and files are in the browser's private storage for the site (OPFS). A second implementation of either would have been a second set of bugs. An import of a Node module without a shim fails the build.

**What a browser doesn't give.** TCP, UDP, multicast, SSH and starting programs. Their modules fail with a message that says to use the desktop app, and the interface doesn't offer them. The list is in `spec/docs/11-decisions-needed.md`, F-80.

**Servers that refuse other sites.** Some, such as terrain.ardupilot.org and firmware.ardupilot.org, don't let a page of another site read their answers. The server of the page asks them instead, at `/relay/<host>/…`. It takes only the hosts in `apps/web/src/relay-hosts.ts`, only GET and HEAD, and only from its own pages. A static web host without the relay serves the app too, without elevation, firmware and parameter descriptions.

**Map tiles** come from a service worker (`public/sw.js`), which asks the page for them, in place of Electron's `tile:` scheme.

**Where it can be served.** Web Serial, WebUSB, Web Bluetooth, service workers and OPFS need https or localhost. A page that came by https can't open `ws://` links to other computers, only `wss://`.

Libraries, all MIT: `@noble/hashes` and `@noble/ciphers` (Web Crypto can't answer synchronously, as Node's calls do), `buffer`, `path-browserify`, and `fflate`, which was used already.
