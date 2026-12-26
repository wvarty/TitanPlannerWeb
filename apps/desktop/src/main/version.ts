import { app } from 'electron'

/** 'release' for one from main: scripts/build.ts */
declare const TGCS_CHANNEL: string | undefined
export const devBuild = typeof TGCS_CHANNEL === 'undefined' || TGCS_CHANNEL !== 'release'

/** CI's run; none in a build made by hand. scripts/build.ts */
declare const TGCS_BUILD: string | undefined
/** 0.5.0.123: each build is newer than the one before. */
export const version = (): string => app.getVersion() + (typeof TGCS_BUILD === 'string' && TGCS_BUILD ? `.${TGCS_BUILD}` : '')
