# Titan Planner Web

<p align="center">
   <img width="300" height="300" alt="icon" src=".github/icon.png"/><br><br>
   <a href="https://github.com/Titan-Dynamics/TitanPlanner">Titan Planner</a>, the Titan Dynamics edition of Mission Planner, rebuilt in Electron, React and TypeScript for Windows, macOS and Linux
   <br><br>
   <img width="1440" height="868" alt="FLY" src=".github/screenshots/fly.png" /><br><br>
   <img width="1440" height="868" alt="PLAN" src=".github/screenshots/plan.png" /><br>
</p>

---

## Enhancements

Titan Planner on all three desktop systems, without Mono or .NET: the FLY, PLAN, SETUP and CONFIG screens, the ways it
connects to a vehicle, firmware, logs, the 3D map, video, plugins and scripts, with Titan Planner's settings, files and
wording. On top of that, a redesigned interface in dark and light themes, and the bugs found in Titan Planner along the
way fixed here, each with a test.

**See [spec/docs/07-parity-matrix.md](spec/docs/07-parity-matrix.md) for each feature, the test that proves it and
what is still open, and [docs/parity](docs/parity) for the Titan Planner bugs fixed here.**

---

## Installation

### Windows, macOS, Linux

Grab the latest installer from [Releases](https://github.com/wvarty/TitanPlannerWeb/releases/latest): the
`setup.exe` for Windows, the `.dmg` for macOS, the `.AppImage` or `.deb` for Linux. The app will notify you on updates
from then on. The [Development Build](https://github.com/wvarty/TitanPlannerWeb/releases/tag/development-build) is
the latest from `development`.

The installers are not signed yet. On Windows, SmartScreen asks first: choose More info, then Run anyway. On macOS,
allow it in System Settings > Privacy & Security.

### Building from Source

Requires Node.js 22.12 or later (Node 24 LTS recommended; not 25 or later, which no longer ship corepack). No compiler
is needed.

```bash
git clone https://github.com/wvarty/TitanPlannerWeb.git
cd TitanPlannerWeb
corepack pnpm install
corepack pnpm dev
```

`corepack pnpm package` builds the installers for your system into `apps/desktop/release`. See [AGENTS.md](AGENTS.md)
for the tests and the rest of the commands.

---

## Platform Support

| Platform | Status |
|----------|--------|
| macOS (Apple silicon) | ✅ Built and tested |
| Windows | ⚠️ Built by CI, not yet tested on a PC |
| Linux | ⚠️ Built by CI, not yet tested |
| macOS (Intel) | ❌ No build yet |

---

## Data Sources

- Live ADS-B traffic: [adsb.fi](https://adsb.fi) open data (personal, non-commercial use)
- Motor frame diagrams: [ArduPilot documentation](https://ardupilot.org/copter/docs/connect-escs-and-motors.html) (CC BY-SA 3.0), shipped in `packages/core/data/MotorFrames/`
- Firmware: [firmware.ardupilot.org](https://firmware.ardupilot.org/)
- Terrain heights: [terrain.ardupilot.org](https://terrain.ardupilot.org/) (SRTM)
- Airports: [OurAirports](https://ourairports.com/data/) (public domain), shipped in `packages/core/data/airports.csv`
- US temporary flight restrictions: [FAA TFR](https://tfr.faa.gov/)

## Upstream

- Titan Planner: https://github.com/Titan-Dynamics/TitanPlanner
- Mission Planner: https://github.com/ArduPilot/MissionPlanner
- ArduPilot website: http://ardupilot.org/planner/

## License

GPL v3, as Titan Planner. See [COPYING.txt](COPYING.txt).
