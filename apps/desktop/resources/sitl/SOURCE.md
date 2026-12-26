# ArduPilot's simulator (SITL)

Copter, Heli, Plane, Rover, Sub and AntennaTracker **4.7.2**, for macOS 13 or later on Apple silicon and for Linux on x86-64; Copter, Heli, Plane, Rover and Sub **4.7.4-beta1** for Windows on x86-64.

- Source: https://github.com/ArduPilot/ardupilot, tag `Copter-4.7.2` (the same commit as `Plane-4.7.2`, `Rover-4.7.2`, `Sub-4.7.2` and `Tracker-4.7.2`), commit `fb773567896014da007bca58358704d4a0d8516f`, unchanged, with the submodules it names. For Windows: commit `87818d913b8d65f954a31dccbca64999e1b83dcb`.
- Licence: GNU General Public License, version 3 (`COPYING.txt` there). The source above is the complete corresponding source.

## What is here

| | |
|---|---|
| `darwin-arm64/` | the programs, stripped. They need nothing but macOS's own libSystem and libc++ |
| `linux-x64/` | ArduPilot's own builds, from `https://firmware.ardupilot.org/<Vehicle>/stable-4.7.2/SITL_x86_64_linux_gnu/` (Heli: `SITL_x86_64_linux_gnu-heli/`), linked statically |
| `win32-x64/` | ArduPilot's own builds, from `https://firmware.ardupilot.org/Tools/MissionPlanner/sitl/`, 2026-12-26: `PlaneStable`, `CopterStable`, `RoverStable` and `Stable` (Sub). What is there is the newest of the stable branch, a beta at times; no older one is kept, and there is no AntennaTracker. The three DLLs are Cygwin's (`cygwin1.dll`, LGPL v3 or later, https://cygwin.com) and GCC's runtime (GPL v3 with the runtime library exception), all that the programs name |
| `vehicleinfo.py` | `Tools/autotest/pysim/vehicleinfo.py`: which parameters go with which model |
| `default_params/` | the parameter files it names for the models in the app's list, from `Tools/autotest/default_params/`, and `plane.parm` from `Tools/autotest/models/` |
| `aircraft/Rascal/` | from `Tools/autotest/aircraft/`: the aircraft of the `jsbsim` model, without its FlightGear parts. JSBSim itself is not included |

## Building for macOS

With Apple's command line tools and Python 3.12:

```sh
git clone --depth 1 --branch Copter-4.7.2 --recurse-submodules --shallow-submodules https://github.com/ArduPilot/ardupilot.git
python3.12 -m venv venv
venv/bin/pip install empy==3.3.4 pexpect future lxml setuptools packaging intelhex dronecan
export PATH="$PWD/venv/bin:$PATH" MACOSX_DEPLOYMENT_TARGET=13.0 AP_BUILD_ROOT=.
cd ardupilot
python waf configure --board sitl
python waf build -j6 --targets bin/arducopter,bin/arduplane,bin/ardurover,bin/ardusub,bin/antennatracker
python waf build -j6 --targets bin/arducopter-heli
strip build/sitl/bin/*
```

- Heli has a run of its own: with a heli target in the list, waf compiles every vehicle as a helicopter (`get_legacy_defines` in `Tools/ardupilotwaf/ardupilotwaf.py`).
- `MACOSX_DEPLOYMENT_TARGET` is Electron's oldest macOS. Without it the programs run only on the version they were built on, or later.
- `AP_BUILD_ROOT` keeps the path of the build folder out of them.

After a change of version, run `corepack pnpm test:sitl`: it starts every model.
