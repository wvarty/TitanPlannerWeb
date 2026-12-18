# Parameters in the interface

Rows P-CFG-01 to 04, P-FLY-14, P-CORE-16, and P-FIX-02, 38, 45 as far as they concern these pages. The logic under them (table, files, names, metadata, write by name) is in `params.md`.

Tests, by the short names used below:

- **unit**: `packages/ui/test/params.test.ts`, `packages/core/test/params/*.test.ts`, `packages/core/test/host/params.test.ts`
- **docs**: `packages/services/test/params.test.ts`
- **host**: `apps/desktop/test/params.sitl.test.ts`, the link host against ArduCopter SITL
- **fake**: `apps/desktop/tests/params.spec.ts`, the built app with a made-up quad of some 3000 parameters
- **sitl**: `apps/desktop/tests/params.sitl.spec.ts`, the built app against ArduCopter SITL

## Full Parameter List and the Params tab (ConfigRawParams.cs)

| Behavior in TP | Ours | Proof |
|---|---|---|
| One control for CONFIG and for FLY's tab, there with the groups folded | `packages/ui/src/params/FullParamList.tsx`, `embedded` on FLY | fake |
| Columns Name, Value, Default, Units, Options, Description, Fav; no Default and no Not Default without defaults | same; on FLY the value is always a field | fake (columns in use), no Default: not proven |
| Widths kept under `rawparam_<column>_width`, only for a resized one; `rawparam_panel1collapsed` | same keys, CONFIG's list only | not proven |
| Prefix tree; a group filters, hiding the groups clears it | same, with the number in each | fake |
| Search in name and description, the names that start with it suggested, empty again on leaving | same; nothing is filled in by itself | unit, fake |
| Modified, Not Default | same; one excludes the other, as in TP's filter | fake (Modified), core unit |
| Favorites first, in `fav_params` | same | unit, fake |
| Value typed, sums worked out, text refused, read-only refused with its message, out of range asked | same | fake; read-only: core unit |
| Options picked by name, bits ticked | in the Options column of the selected row, and beside the table | fake |
| Load: the file's values become changes; calibration, out of range and unknown ones each asked about | one window with the three questions (`loadReport`) | sitl |
| A .param or .parm file dropped on the list | Load; TP has no drop here | fake |
| Save | same, TP's file format | sitl |
| Compare: the differences, a tick each, into the table | `CompareDialog.tsx` | sitl |
| Write Params, Ctrl+S: changed ones only, enables first, failures kept as changed, read-back values told, unlisted ones by name, reboot notice | same; one window with everything at the end, only when there is something to say | sitl, host, unit, fake (Ctrl+S, the reboot notice in flight); Cancel halfway: core unit only |
| List got again when the number of parameters changed, not in flight | same (`params.counts`) | host, sitl |
| Refresh, asking first in flight | same; also asks when changes would be lost | sitl (disarmed), the question in flight: not proven |
| Reset to default and reboot | same, its question first | sitl |
| Reboot | in the More menu, with its question | not proven |
| Commit Params, where the layout shows it, and Ctrl+Y everywhere | same; the vehicle's answer is shown | sitl (Ctrl+Y); the value is there after a reboot |
| F5 everywhere: gets the parameters again | same, through Refresh's question | not proven |
| Smooth with 1,500 or more | only rows in sight are drawn | fake: 3000 rows scrolled and searched, no task over 200 ms |

The detail beside the table (number, steps, slider, facts, Back to, Use default) is the design's; TP shows these in tooltips and cells. It goes when the window is narrow. The design's "Also on", caution and history are sample content and aren't there.

## Standard and Advanced Params (ConfigFriendlyParams.cs, ConfigFriendlyParamsAdv.cs)

| Behavior in TP | Ours | Proof |
|---|---|---|
| Lists those with a display name of the page's level; Advanced also those without a level | `friendly.ts` | unit |
| Groups by the name's first part in plain words, Favorites first, those alone under Other settings | same, 130 names from TP | unit |
| Every word found in title, name, description or group | same | unit, fake |
| Written as it is changed, Undo back to what it was as the page opened | same; the last write is also told at the top | fake |
| Range beside the number, in the warning color outside it; "Takes effect after a restart." | same | unit |
| Read-only ones can't be changed | same | not proven |
| Ctrl+S writes the one still being typed | same | not proven |

## Descriptions (ParameterMetaDataRepositoryAPMpdef.cs)

| Behavior in TP | Ours | Proof |
|---|---|---|
| apm.pdef.xml of each vehicle from autotest.ardupilot.org, new after 7 days; the firmware version's own first | `packages/services/src/params/params.ts` | docs (against a local server) |
| The built-in copy without internet | `packages/ui/assets/param-metadata.json`, made by `tools/param-metadata/param-metadata.ts` from the XML in `packages/core/data` | unit, fake |

The XML is read outside the interface; what the interface gets is ready-made, about 8 ms of work where the XML took 124 ms. After changing the XML, run `node tools/param-metadata/param-metadata.ts`; a unit test fails when the two differ.

## Bugs in TP fixed here

- `Settings.cs` SetList, `ConfigRawParams.cs:1396`: the last favorite can't be removed. It can.
- `ConfigRawParams.cs`: changes stay in the table after switching vehicles and are written to the other one. Each vehicle has its own table.
- `ConfigRawParams.cs:1316-1339`: Reset says it worked whatever the vehicle answered, and Commit Params does too, as does Ctrl+Y (`MainV2.cs` ShortcutWriteStorage). Ours say what the vehicle answered. ArduPilot denies a commit, as it stores each parameter when it is written; Commit says that.
- `ConfigRawParams.cs`: a second file loaded without a vehicle keeps the first one's values. It replaces them.
- `ParameterMetaDataRepositoryAPMpdef.cs`: one set of descriptions for the whole program, swapped by whichever version came last. Each firmware and version has its own.
- `VersionDetection.cs`: throws on versions with a letter.
- `paramcompare.cs`: asks about the range once for each row.

## Not ported, or different

- Titan Planner's layouts never show Standard and Advanced Params (`displayStandardParams` and `displayAdvancedParams` are forced off), while the design and P-CFG-04 have them. Ours are shown. To be decided.
- Presets from GitHub: Titan Planner removed them, so they aren't here.
