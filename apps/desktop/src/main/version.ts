/** 'release' for one from main: scripts/build.ts */
declare const TGCS_CHANNEL: string | undefined
export const devBuild = typeof TGCS_CHANNEL === 'undefined' || TGCS_CHANNEL !== 'release'

/** package.json's, of this code: the installed app's own may be older */
declare const TGCS_VERSION: string | undefined
/** CI's run; none in a build made by hand. scripts/build.ts */
declare const TGCS_BUILD: string | undefined
/** 0.5.0.123: each build is newer than the one before. */
export const version = (): string => (typeof TGCS_VERSION === 'string' ? TGCS_VERSION : '0.0.0') + (typeof TGCS_BUILD === 'string' && TGCS_BUILD ? `.${TGCS_BUILD}` : '')
/** The main window's: a development build has its number there. */
export const title = (): string => (devBuild ? `TitanGCS ${typeof TGCS_BUILD === 'string' && TGCS_BUILD ? version() : '(dev build)'}` : 'TitanGCS')
