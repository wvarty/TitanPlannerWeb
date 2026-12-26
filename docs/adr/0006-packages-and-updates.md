# 0006. Packages, and how the app updates itself

Status: accepted, 2026-12-18. The release host and the certificates are open (D-14).

## Packages

`node apps/desktop/scripts/package.ts` (`pnpm package`) makes the packages for macOS, Windows and Linux with electron-builder, all three on a Mac. esbuild and Vite put all code into `dist`, so no `node_modules` folder is shipped. The native parts of `serialport` and `usb` are copied to `dist/native` for the system being packaged: `supportedArchitectures` in `pnpm-workspace.yaml` has pnpm fetch them for the others, and nothing is compiled.

The script then looks into each package: every program and library must be for that system, `app.asar` must hold what it should and no path of the building computer. It starts the package made for the system it runs on and runs two end-to-end specs on it.

`@electron/asar` 3.4.1 (MIT, from the Electron project) is a development dependency, for reading the packages.

The Mac package is signed ad hoc, which is enough for the Mac that built it. Others refuse it until there is a Developer ID and notarization. Windows shows its SmartScreen warning until there is a certificate.

## Updates

Our own code (`apps/desktop/src/main/updater.ts`) and not `electron-updater`. That one refuses to update an unsigned Mac app and wants its own `latest.yml`. TP's releases have `version.txt`, `checksums.txt` and `ChangeLog.txt` under a stable and a development address, and ours have the same.

Unlike TP, the whole package is downloaded, not the files that changed (D-14, recommended answer).

By the maintainer (2026-12-26), a new version of TitanGCS is put in place as it is opened, before its window is there (`start-update.ts`, `splash.ts`): a small window checks, downloads, installs, and the new version starts. Titan Planner shows a notice and waits for the person. The app that is there opens instead when

- the host does not answer in 5 s, nothing arrives for 30 s, or anything else fails;
- the person presses Skip, which is there until the installing begins; it is offered again at the next start;
- it was started to open a file, "Install updates on start" (`update_at_start`) is off, or `offline` is on;
- this copy can't replace itself (the .deb, the portable zip): the notice of before is there for those;
- that version was installed already and isn't the one that runs (`update_tried`), so that a failing one can't keep the app from opening.

Nothing is installed by itself while the app is open. On Windows nothing is shown while the installer runs, as it is silent.

Every build of CI has the run's number behind its version (`TGCS_BUILD`: 0.5.0.123, `src/main/version.ts`), a release too, so each push to `development` or `main` is newer than all before it and nobody raises a number for it, as with Titan Planner's `1.3.*`. A build from `development` is offered every later build of `development` and no release, and a release the later releases alone, which are made when `development` is merged into `main`; "Dev updates" (`beta_updates`, ticked by itself in a development build) changes from one to the other. Titan Planner offers a development build the release too. The packages' own version stays 0.5.0, as electron-builder takes three numbers.

Trust rests on https and on who can write to the release host: `checksums.txt` comes from the same place as the package, so it finds damage, not a forger. Signing the releases would close that, and needs the certificates of D-14.
