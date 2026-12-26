# The desktop app, its packages and updates

Tests: `I` is `apps/desktop/test/import.test.ts`, `D` is `updater.test.ts` there, `LG` is `logging.test.ts` there, `N` is `packages/core/test/updates/release.test.ts`, `P` is `apps/desktop/tests/platform.spec.ts`, `K` is `packaged.spec.ts` there, `G` is `scripts/package.ts`, which checks what it has made. "Not proven" means that nothing here proves it.

| In Titan Planner | Source | Here | Proof |
|---|---|---|---|
| P-SYS-01 Packages | `Msi/`, `Linux/build.sh` | `electron-builder.yml`, `scripts/package.ts` | G, for macOS arm64 (dmg, zip), Windows x64 (installer, zip) and Linux x64 (AppImage, deb). K and the connection specs ran on the packaged Mac app. The Windows and Linux ones were only looked into, never started |
| P-SYS-02 A new release is looked for once a day, a Dev build at each start with "Dev updates" or on a Dev build | `Update.cs` CheckForUpdate | `updater.ts`, `shell/platform.tsx` | D "offers a newer release ...", "follows the development builds or the releases ...". P "without an address it says so". Once a day: not proven |
| The five latest changes, this project's first | `UpdateNotice.cs` | `release.ts` parseChangeLog | N, TP's four `UpdateNoticeTests` by name; P "a new version is shown ..." |
| Progress, checksum, then the swap | `UpdateDownload.cs`, `Updater` | `updater.ts` | D "downloads, checks ...", "keeps nothing ...", "swaps the app ..." (a small signed app on macOS). The app's own code alone (`code.ts`, `start.ts`): D `code.test.ts` and "gets the code alone ...". By hand on macOS, 2026-12-26, two packages: 0.5.0.1 got 9 MB, started as 0.5.0.2 with its signature whole; broken code gave way to the package's own. The Windows installer's silent run: not proven |
| P-SYS-03 Import of the settings, the profiles and the files, from SETTINGS (F-101: a start does not ask); nothing overwritten; 512 MB kept free; goes on after a stop | `DataFolderMigration.cs`, `Settings.cs` | `main/import.ts`, `shell/platform.tsx` | I, five tests; P "a start does not ask for its settings; SETTINGS imports them" |
| P-SYS-04, P-FIX-21 Logs and crash dumps are kept to 100 MB of each kind | `MainV2.cs`, `DataCleanup.cs` | `logging.ts`, `main/platform.ts` | LG. Dumps: not proven |
| P-SYS-06 The window shows once it is painted | `MainV2.cs` | `windows.ts` | Not measured |
| P-SYS-07 CI builds, tests and packages on three systems | `main.yml` | `.github/workflows/ci.yml` | Not run: there is no repository yet |
| While a board or radio is flashed, quitting, closing the main window and reloading its page ask first; an update and "reset all settings" are refused | ours; TP goes without a word | `main/flashing.ts`, `shell/platform.tsx` | `flashing.test.ts` (the question, the update); `tests/flashing.spec.ts`, with a made-up SiK radio that gets all of its firmware. Windows shutting down, and the settings reset: not proven |
| P-SHELL-10 A pop-out opens where it was left | `FlightData.cs` | `windows.ts` popOut | Not proven |
| P-SHELL-11 Starts maximized, or where it was left | `MainV2.cs` | `windows.ts` openMain | Not proven: tests keep windows hidden |
| P-SHELL-21 The icon | `Resources/mpdesktop.ico` | `resources/icon.*`, enlarged from its 256 px | In the packages |
| P-OFF-04 Works without a network | | | The specs run with `offline` set. Not proven with the network off |
| P-FIX-44 The Bluetooth search can't crash the app | | Web Bluetooth | E "a Bluetooth radio ..." (connections) |
| P-FIX-46 Packages are whole | | G | G |
| P-UP-06 Linux packages | `Linux/build.sh` | AppImage and deb | G. Not started on Linux |
| P-UP-18 A bad port driver doesn't hide the others | `CommsSerialPort.cs` | `ports.ts` | Not proven for a bad driver |
| P-UP-26 Vehicle text can't make a link | `CustomMessageBox.cs` | Our dialogs show text as text and know no `[link;...]` markup, so there is nothing to neutralize | `LinkMarkupTests` don't apply |
| The computer stays awake while the app is open | `MainV2.cs`, line 922 | `main/platform.ts`; the screen too, while a vehicle is armed | Not proven |
| Web Tools: AM32, TitanLRS, Backpack, EdgeTX Buddy | `ConfigWebPage.cs` and its four pages | `main/web-view.ts`, `setup/pages/webtools` | P "a website is shown ...", with a page of the test's own. The four sites and their device choosers: not proven |
| Permissions: the interface gets media, full screen and the clipboard; a website gets nothing but its own devices | ours | `security.ts`, `web-view.ts` | P, both tests |

## Long run

`tests/longrun.sitl.spec.ts` with `TGCS_LONG=24`, on the packaged macOS app (arm64), hidden, connected by TCP to ArduPilot's copter at real speed, going through PLAN, CONFIG, SETUP and FLY: **passed** (24.5 min, 18 December). No console errors, and the flight mode still shown at the end. The memory each process kept, in MB, measured after a collection in the page and in its workers, at minutes 1, 12 and 24:

| | 1 | 12 | 24 |
|---|---|---|---|
| Page JS heap | 18.4 | 21.8 | 21.5 |
| Window (Tab) | 268 | 284 | 249 |
| Main (Browser) | 207 | 210 | 168 |
| GPU | 122 | 122 | 98 |
| Link host | 142 | 137 | 109 |
| Services | 135 | 128 | 110 |

No leak was found. Two things a person will see in Activity Monitor, both found while looking for one:

- With nothing measuring it, the window's footprint grows from 170 MB to about 310 MB in the first 20 minutes on FLY, then falls back to 283 MB at minute 24 and was 286 MB at minute 26, when the run was stopped (the packaged app started without the test tool, measured with `footprint`). Chromium's own memory dump shows this is garbage, not memory that is held: the message events and their copies of the data in the seven bundled plugins' workers, which receive every telemetry update (about 5 a second each) and do too little work for their collector to run often. A forced collection in the workers gave back 42 of the 56 MB gained in 6 minutes; one in the page gave back nothing.
- Offline, the 3D map asks again for every tile it doesn't have every 30 s (`OFFLINE_MS` in `core/src/map3d/terrain.ts`), about 170 requests each time, each logged by the browser as a 404. This makes about 2 MB a minute of the same kind of garbage, in the tile workers.

Earlier, the long run failed only on those 404 lines (the test machine has no internet and no cached tiles). The test now leaves out failures to load `tile://` addresses, and it collects in the workers as well as the page before it measures.

## Differences

- An update is the app's own code in one file, or the whole package, not the files that changed, so TP's tests for ranged zip downloads (`TheDirectoryGivesEachFileAndWhereItIs`, `TheChangedFilesComeOutOfTheirParts`, `NearFilesShareARequest`, `AZip64DirectoryIsFoundThroughItsRecord`) have nothing to test here.
- The releases are those of the repository, `https://github.com/Titan-Dynamics/TitanGCS/releases`, in the layout TP's `app.config` has for its own: `latest/download/version.txt`, and `download/development-build/version.txt` for Dev updates, with `checksums.txt` and `ChangeLog.txt` beside them. A packaged app looks there; `TGCS_UPDATE_URL` at build time (CI: the repository it runs in) or the setting `update_url` gives another address. One run from source, or by a test, has none, and says so. The repository's former addresses are sent on by GitHub, so a copy installed from them still finds its updates.
- An update is installed as the app is opened, before its window, where Titan Planner asks (docs/adr/0006-packages-and-updates.md; `start-update.test.ts`). From SETTINGS it is still asked for.
- An update isn't installed while a vehicle is armed.
- The portable Windows zip and the deb can't replace themselves. The download is shown in its folder.
- The data folder is `Documents/TitanGCS`, beside TP's `Documents/TitanPlanner`: the import copies TP's settings and files, and changes none of TP's. TP's map tiles and elevation in `%ProgramData%\TitanPlanner` aren't.
