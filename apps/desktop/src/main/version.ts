import { app } from 'electron'

/** Of a development build, which has the number of the version it goes before: CI's run. scripts/build.ts */
declare const TGCS_BUILD: string | undefined
/** 0.5.0, or 0.5.0.123 for a development build, so that each is newer than the one before. */
export const version = (): string => app.getVersion() + (typeof TGCS_BUILD === 'string' && TGCS_BUILD ? `.${TGCS_BUILD}` : '')
