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

Trust rests on https and on who can write to the release host: `checksums.txt` comes from the same place as the package, so it finds damage, not a forger. Signing the releases would close that, and needs the certificates of D-14.
