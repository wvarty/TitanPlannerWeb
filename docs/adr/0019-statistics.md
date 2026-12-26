# 0019. Anonymous usage statistics

Status: accepted by the maintainer, 2026-12-26. It takes the place of D-09's "none".

The interface sends what of it is used to PostHog's US cloud, as TP does (`ExtLibs/Utilities/Tracking.cs`), to a project of its own. `packages/ui/src/analytics`:

- `events.ts` is the whole list: which calls to the other processes are counted, which settings, and what is said of each. An event's properties are picked one by one, never passed on.
- `index.ts` starts it 3 s after the interface, and follows the screens, the theme, the parameters' loading (`paramsLoaded`), the arming and the links lost while armed.
- `track.ts` is for what has no call or store of its own. Only words of the app's own may be given to it.

**Anonymous** is PostHog's own: a random id for each install, with no names, logins or profiles, as the app has none. Every press is counted too (autocapture), with the text and the label of what was pressed, and PostHog's usual properties: system, browser, screen, time zone, and the country and city of the IP address. What an event is of is in its name, `plan_opened` and not `screen_opened`, as PostHog's lists show no more. One of a part that stopped (`help_crashed`) has the part and the error's text. Otherwise the app's own events carry no positions, files, addresses, parameters or vehicle ids. What comes after the # of the page's address is always cut off: on a joined phone it is the key to the laptop (0017). What is typed is not sent, nor is there session recording.

**When nothing is sent:** with "Opt out of anonymous statistics" in SETTINGS ticked, TP's `analyticsoptout`, which comes over with TP's settings; then the library isn't even loaded. Nor in `pnpm dev`, with made-up vehicles, or in the app's tests. Without the internet what was counted is dropped: nothing waits for it, and no error is shown.

**The library:** `posthog-js` 1.467 (Apache-2.0 and MIT, compatible with GPL v3), in its `no-external` build, which fetches no programs from anywhere. 408 kB, loaded on its own and late. The desktop app's content policy lets the interface reach `us.i.posthog.com` and nothing else.

`update_installed` has the version it was `from` and the one it is `to`, and `on_start`: whether it was installed as the app was opened, or by hand. It is told at the first start of the new version, against the one that ran before (the `last_version` setting).
