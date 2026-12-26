<div align="center">

<img width="128" height="128" alt="" src=".github/icon.png">

# TitanGCS

**A modern ground control station for ArduPilot vehicles.**<br>
Windows, macOS, Linux, Android and the browser.

[**Download**](https://github.com/Titan-Dynamics/TitanGCS/releases/latest) &nbsp;·&nbsp;
[Development build](https://github.com/Titan-Dynamics/TitanGCS/releases/tag/development-build) &nbsp;·&nbsp;
[Build it yourself](#build-from-source) &nbsp;·&nbsp;
[Report a problem](https://github.com/Titan-Dynamics/TitanGCS/issues)

<img alt="FLY: the HUD, the dashboard and the vehicle followed over 3D terrain" src=".github/screenshots/fly.webp">

</div>

TitanGCS flies, plans, sets up and simulates multirotors, planes, VTOLs, helicopters, rovers and subs over MAVLink. It
is [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner), the Titan Dynamics edition of Mission Planner,
rebuilt from the ground up in TypeScript, React and Electron. It needs no .NET and no Mono, and it reads Titan Planner's
settings, missions, parameter files and logs.

## What it does

### Fly

- **One map, four views.** 2D, 3D, Chase and FPV are one scene over real terrain, with the mission, fence, rally points,
  traffic and every vehicle in it.
- **A HUD that keeps up.** Titan, Snipes, Recon and Legacy styles, drawn with every frame between the vehicle's reports,
  over live video if you like.
- **Your dashboard.** Tiles with trends, bars, units and warning levels. Tabs dock, move and pop out into windows.
- **Many vehicles.** Several links at once, several vehicles on each, formations and swarms.

### Plan

<img alt="PLAN: a mission on satellite imagery, with its terrain profile" src=".github/screenshots/plan.webp">

- Missions, fences and rally points, checked against the terrain and the fence as you draw.
- Survey grids with camera footprints, a terrain profile, and mission files that Mission Planner reads too.
- Some 90 map providers, your own WMS, WMTS and custom maps, and offline maps to take to the field.

### Set up and tune

<img alt="SETUP: Motor Setup" src=".github/screenshots/setup.webp">

- Firmware, calibration, radio, motors, servos, flight modes, failsafes, batteries, OSD, joystick and gimbals.
- Every parameter with its description, range and default, with search, compare and favorites.
- DroneCAN, RTK injection, SiK radios, TitanLRS, MAVFTP, and logs with graphs, FFT and automatic analysis.

### Simulate

<img alt="SIMULATION: pick a vehicle and a place, and press Start" src=".github/screenshots/simulation.webp">

- ArduPilot's own simulator built in: pick a vehicle and a place, press **Start**.
- Wind, turbulence, speed, swarms, and a simulated TitanLRS link with range and fading.
- A camera on each vehicle, streamed as RTSP and shown behind the HUD.

### On a phone or a tablet

<img alt="The same flight on a tablet and a phone" src=".github/screenshots/devices.webp">

- Layouts made for touch. Commands that matter are sent by sliding, not by a stray tap.
- **Join a laptop**: scan its code and the phone shows the same flight, with video. The laptop decides who has control.
- The Android app connects by itself too, over USB, UDP and TCP.

### In your colors

<img alt="Recon, Snipes, Neon Dusk and Glacier" src=".github/screenshots/themes.webp">

Six themes, each dark and light: Titan Dynamics, Snipes, Recon, Glacier, Neon Dusk and Burnt Kermit. A theme is a folder
with a JSON file: [write your own](docs/themes.md).

### And

- **Connections:** serial, TCP, UDP, WebSocket, Bluetooth LE and WinUSB, auto-connect, discovery on the network, MAVLink
  signing, and mirrors to other ground stations.
- **Video:** RTSP, UDP, MJPEG, HLS, capture cards and GStreamer pipelines, with the HUD recorded over it.
- **Extend it:** [JavaScript plugins](docs/plugins.md) with permissions, and [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner)'s Python scripts.

## Install

| | |
|---|---|
| **Windows** 10 or later | `TitanGCS-…-win-x64-setup.exe`, or the `.zip` to run without installing |
| **macOS**, Apple silicon | `TitanGCS-…-mac-arm64.dmg` |
| **Linux**, x64 | `TitanGCS-…-linux-x86_64.AppImage`, or the `.deb` |

Get them from the [latest release](https://github.com/Titan-Dynamics/TitanGCS/releases/latest), or the newest changes from
the [development build](https://github.com/Titan-Dynamics/TitanGCS/releases/tag/development-build). To update,
install the newer one over it.

The installers are not signed yet, so the system asks the first time:

- **Windows:** in SmartScreen choose **More info**, then **Run anyway**.
- **macOS:** open System Settings > **Privacy & Security** and choose **Open Anyway**.

**Coming from [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner)?** TitanGCS installs beside it and offers to import its settings and files on the first start,
and later in SETTINGS > **Import from Titan Planner**. Nothing of Titan Planner's is changed.

### Where it runs

| | Status | Notes |
|---|---|---|
| Windows x64 | ✅ In use | |
| macOS, Apple silicon | ✅ In use | |
| Linux x64 | 🧪 Built, needs testers | |
| Android 8 or later | 🧪 Early | [Build it](#build-from-source): there is no download yet |
| Chrome and Edge | 🧪 Early | USB serial, Bluetooth and WebSocket links. UDP, TCP, SITL and scripts need the desktop app |
| iPhone and iPad | 🧪 Early | In the browser, joined to a laptop |
| macOS, Intel | ❌ | No build |

## Build from source

You need [Node.js](https://nodejs.org) 22.12 or later (24 LTS is best; 25 and later no longer ship corepack). No compiler
is needed.

```bash
git clone https://github.com/Titan-Dynamics/TitanGCS.git
cd TitanGCS
corepack pnpm install
corepack pnpm dev
```

| Command | What it does |
|---|---|
| `corepack pnpm dev` | The app from source, reloading as you change it |
| `corepack pnpm package` | Installers for your system, in `apps/desktop/release` |
| `corepack pnpm web` | The browser app, at http://localhost:5180 |
| `corepack pnpm --filter @tgcs/mobile apk` | The Android app; needs JDK 21 and the Android SDK |
| `corepack pnpm check` | Types, lint and unit tests |

[docs/engineering.md](docs/engineering.md) says how it is put together, [AGENTS.md](AGENTS.md) has the rules and the other
commands, and [docs/adr](docs/adr) why things are as they are.

## How far along it is

Version 0.5 is a preview: keep a ground station you trust at hand while you fly with it. Each feature of [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner) has
a row in the [parity matrix](spec/docs/07-parity-matrix.md) with the test that proves it, or what is still missing. The
Titan Planner bugs found and fixed on the way are in [docs/parity](docs/parity).

Something wrong or missing? HELP > **Report a problem** opens an [issue](https://github.com/Titan-Dynamics/TitanGCS/issues)
with your version filled in.

## Data and credits

- [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner) and
  [Mission Planner](https://github.com/ArduPilot/MissionPlanner), which this is built on, and
  [ArduPilot](https://ardupilot.org), whose [firmware](https://firmware.ardupilot.org/), simulator and
  [terrain heights](https://terrain.ardupilot.org/) (SRTM) it uses
- Motor diagrams: [ArduPilot documentation](https://ardupilot.org/copter/docs/connect-escs-and-motors.html) (CC BY-SA 3.0)
- Live traffic: [adsb.fi](https://adsb.fi) open data, for personal, non-commercial use
- Airports: [OurAirports](https://ourairports.com/data/) (public domain). US flight restrictions: [FAA](https://tfr.faa.gov/)
- Map imagery belongs to its providers, who are named on the map

## License

[GPL v3](COPYING.txt), as [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner).
