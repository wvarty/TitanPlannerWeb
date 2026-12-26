import { speechDefaults, type SpeechConfig } from '@tgcs/core/api/speech.ts'
import { readSetting } from './settings.ts'

/** TP's speech settings under their keys, with the texts and limits its questions offer. */
export const speechConfigOf = (): SpeechConfig =>
  Object.fromEntries(Object.entries(speechDefaults).map(([k, v]) => [k, readSetting(k, v)])) as SpeechConfig
