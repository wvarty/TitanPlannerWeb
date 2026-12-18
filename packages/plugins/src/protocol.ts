/** Between a plugin's worker and the window. */
import type { Manifest, VehicleRef } from './api.ts'

/** Stands for a function of the plugin. */
export interface Callback { $cb: number }
/** What a plugin added to the interface. Of one kind and key there is one; undefined takes it away. */
export type Kind = 'action' | 'mapMenu' | 'hudMenu' | 'planMenu' | 'tab' | 'page' | 'panel' | 'shortcut' | 'layer' | 'markers' | 'hide' | 'icon' | 'paint'

export type ToPlugin =
  | { t: 'start'; main: string; manifest: Manifest }
  | { t: 'event'; cb: number; args: unknown[] }
  | { t: 'cs'; whole: boolean; values: Record<string, unknown> }
  | { t: 'vehicles'; selected: VehicleRef | undefined; all: VehicleRef[] }
  | { t: 'message'; name: string; vehicle: VehicleRef; time: number; data: Record<string, unknown> }
  | { t: 'reply'; call: number; value?: unknown; error?: string }
  | { t: 'paint'; width: number; height: number; dpr: number }
  | { t: 'ping' }
  | { t: 'stop' }
export type FromPlugin =
  | { t: 'set'; kind: Kind; key: string; value: unknown }
  | { t: 'call'; call: number; method: string; args: unknown[] }
  | { t: 'watch'; names: string[] }
  | { t: 'running' }
  | { t: 'declined' }
  /** `fatal`: it could not be loaded */
  | { t: 'error'; text: string; fatal: boolean }
  | { t: 'painted'; picture: ImageBitmap }
  | { t: 'log'; text: string }
  | { t: 'pong' }
  /** it read `cs`: from now on it is sent every change */
  | { t: 'cs' }
  | { t: 'stopped' }
