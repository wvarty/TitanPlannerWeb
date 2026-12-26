# ArduPilot's simulator (SITL)

Copter, Heli, Plane, Rover, Sub and AntennaTracker **4.7.2**, for macOS 13 or later on Apple silicon. ArduPilot has builds to download for Windows and Linux only.

- Source: https://github.com/ArduPilot/ardupilot, tag `Copter-4.7.2` (the same commit as `Plane-4.7.2`, `Rover-4.7.2`, `Sub-4.7.2` and `Tracker-4.7.2`), commit `fb773567896014da007bca58358704d4a0d8516f`, unchanged, with the submodules it names.
- Licence: GNU General Public License, version 3 (`COPYING.txt` there). The source above is the complete corresponding source.

## What is here

| | |
|---|---|
| `darwin-arm64/` | the programs, stripped. They need nothing but macOS's own libSystem and libc++ |
| `vehicleinfo.py` | `Tools/autotest/pysim/vehicleinfo.py`: which parameters go with which model |
| `default_params/` | the parameter files it names for the models in the app's list, from `Tools/autotest/default_params/`, and `plane.parm` from `Tools/autotest/models/` |
| `aircraft/Rascal/` | from `Tools/autotest/aircraft/`: the aircraft of the `jsbsim` model, without its FlightGear parts. JSBSim itself is not included |

## Building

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
