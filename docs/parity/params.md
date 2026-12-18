# Parameters: descriptions, files, lists and write order

Logic only, in `packages/core/src/params/`. `param.ts` and `parampck.ts` belong to the link. Nothing here writes by itself: the functions that write take the link's `set` and are called from a press. Sources read: `GCSViews/ConfigurationView/ConfigRawParams.cs`, `Controls/paramcompare.cs`, `Utilities/{ParamChoices,ParamFileLoad,ParamWriteByName,VehicleParamQueue,ParamLoadProgress}.cs`, `ExtLibs/Utilities/{ParamFile,ParameterMetaDataRepository*}.cs`.

Tests are in `packages/core/test/params/`. Those named after a TP test class are its tests.

| Behavior in TP | Source | Ours | Test |
|---|---|---|---|
| Descriptions, units, ranges, steps and choices from pdef, backup and PX4 files | `ParameterMetaDataRepository*.cs` | `metadata.ts` | `table.test.ts` |
| TitanLRS TX and receiver parameters: the component is known by the "TLRS" `custom_mode` of its heartbeat (autopilot `INVALID`), and described by `TitanLRS.apm.pdef.xml`, which ships with the app. From the maintainer's fork of TP, branch `add-tlrs-param-descriptions`, commit `568e09af3` | `MAVLinkInterface.cs` setAPType, `ParameterMetaDataRepositoryAPMpdef.cs` Reload | `link/vehicle.ts`, `packages/core/data/TitanLRS.apm.pdef.xml` into `param-metadata.json` | `link.test.ts`, `ui/test/params.test.ts` |
| Choices and bitmasks | `ParamChoices.cs` | `choices.ts` | `names.test.ts` (ParamChoicesTests) |
| `.param` and `.parm` files, compared and sorted into what can be loaded | `ParamFile.cs`, `ParamFileLoad.cs`, `paramcompare.cs` | `files.ts` | `files.test.ts` (ParamFileLoadTests) |
| Order of the list, its tree, enables first, system ids last | `ConfigRawParams.cs` | `names.ts` | `names.test.ts` |
| Full Parameter List: search, groups, modified, not default, favorites, range and number checks, sums, reboot needed | `ConfigRawParams.cs` | `table.ts`, `expression.ts` | `table.test.ts` |
| Writing those the vehicle hasn't listed, in passes | `ParamWriteByName.cs` | `write-by-name.ts` | `write.test.ts` (ParamWriteByNameTests) |
| Loading from several vehicles in turn; a delayed write that only sends the last value | `VehicleParamQueue.cs` | `queue.ts` | `write.test.ts` (VehicleParamQueueTests, ParamLoadProgressTests) |

## Bugs in TP fixed here

| TP | What goes wrong | Ours |
|---|---|---|
| `Controls/paramcompare.cs` 59 | Values are compared as text, so one with many decimals is different for ever | Compared as the floats the vehicle holds |
| `ConfigRawParams.cs` 1609 | Decimals come from a rounded logarithm: a step of 0.5 gets none | As many as the step has |
| `ConfigRawParams.cs` 1257 | A search that isn't a valid expression throws | Searched for as it is written |
| `ParameterMetaDataRepository.cs` 79, 111, `ParamChoices.cs` 31 | Choices are cut at commas inside their names | pdef choices keep them |

## Differences from TP

- The two lists of calibration values that a file doesn't load are one, with `BARO*_GND_PRESS` and `BARO_GND_TEMP`.
- A value typed back to the vehicle's own is no longer a change.
- PARAM_ERROR "read only" counts as denied, like "permission denied".
- TP's math library is replaced by a small evaluator of sums.

## Not ported

- `ParameterMetaDataParser.cs`, which makes descriptions from ArduPilot's source. The finished pdef files are read.

## Not proven

- Nothing here has written to a real or SITL vehicle in these tests: they use a made-up link.
