# 0002. Processes and how they talk

Status: accepted, 2026-12-17.

**Decision.** The link host and the services are Electron utility processes. Each gives every window a `MessagePort`; a call carries a method name and parameters, checked against the method's zod schema on arrival (`packages/core/src/rpc`). State comes as three kinds of event: `fast` (latest wins, up to 30 Hz), `state` (changed fields, 5 Hz) and the rest as they happen.

**Why.** A slow page or a blocked renderer cannot delay MAVLink, and a crash in a log parser cannot drop a link. A named, typed method list is what makes "every safety-relevant action is explicit" checkable: the interface can do to a vehicle only what `core/src/api/link.ts` lists.

**Where the link logic lives.** `LinkHost` is in `packages/core`, not in the desktop app. It takes serial ports, sockets and files through a small `LinkPlatform` interface, so tests drive it in process and a later tablet build can supply its own.
