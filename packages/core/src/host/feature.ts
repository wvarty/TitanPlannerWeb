/**
 * A part of the link host that lives in a file of its own: its methods, and what it does with the links as they come and go.
 * Its method map goes in core/src/api/<area>.ts, spread into linkMethods; its factory in host/features.ts, or, when it needs
 * Node, in packages/outputs, handed to the LinkHost by apps/desktop/src/linkhost/host.ts.
 */
import type { LinkEvents } from '../api/link.ts'
import type { MavFtp } from '../ftp/index.ts'
import type { Link, LinkConfig, Vehicle } from '../link/index.ts'
import type { AnyMethods, Handlers } from '../rpc/index.ts'
import type { LinkPlatform } from './link-host.ts'

export interface HostContext {
  readonly config: LinkConfig
  readonly platform: LinkPlatform
  /** the folder of the settings; undefined until the interface has said */
  logDir(): string | undefined
  /** the open links, playback included */
  links(): Link[]
  /** the link and vehicle of a key; throws when it is not connected */
  at(key: string): [Link, Vehicle]
  /** the vehicle the interface has selected (TP MainV2.comPort.MAV) */
  selected(): [Link, Vehicle] | undefined
  ftp(key: string): MavFtp
  emit<K extends keyof LinkEvents & string>(event: K, data: LinkEvents[K]): void
  /** For every link, now and later. What it returns is called when that link goes. */
  onLink(cb: (link: Link) => void | (() => void)): void
}
export interface Feature<M extends AnyMethods> {
  handlers: Handlers<M>
  /** The user lets go of a link: what still runs on its vehicles is ended, while they can still be told. */
  leave?(link: Link): void | Promise<void>
  stop?(): void | Promise<void>
}
export type FeatureFactory<M extends AnyMethods> = (ctx: HostContext) => Feature<M>
