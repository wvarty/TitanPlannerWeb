# 0001. Stack and versions

Status: accepted, 2026-12-17.

The spec names the stack; this records the versions and what was checked (npm registry, the package's licence file and its typings).

| Package | Version | Licence | Used for |
|---|---|---|---|
| electron | 45.8.1 | MIT | Shell |
| react, react-dom | 19.3 | MIT | Interface |
| vite, @vitejs/plugin-react | 8.4, 6.3 | MIT | Renderer build |
| esbuild | 0.28 | MIT | Main, preload and utility process builds |
| typescript | ~6.0 | Apache-2.0 | 7.x is out, but typescript-eslint 8.76 supports up to 6.0 |
| zustand | 5.1 | MIT | Renderer state |
| zod | 4.6 | MIT | Checks every call that crosses a process |
| maplibre-gl | 6.22 | BSD-3-Clause | 2D map |
| three | 0.187 | MIT | 3D map |
| uplot | 1.6 | MIT | Plots |
| @tanstack/react-virtual | 3.15 | MIT | Long tables |
| serialport | 13 | MIT | Serial ports; N-API prebuilds, so no rebuild per Electron version |
| ws | 8.23 | MIT | WebSocket links |
| bonjour-service | 1.4 | MIT | mDNS discovery |
| fflate | 0.8 | MIT | Zip |
| fast-xml-parser | 5.12 | MIT | XML |
| vitest, @playwright/test | 5.1, 1.66 | MIT, Apache-2.0 | Tests |
| electron-builder | 26.18 | MIT | Installers |

All are compatible with GPL-3.0.

Node 24 runs `.ts` files itself, so the build scripts and generators have no build step. That is why `erasableSyntaxOnly` is on.
