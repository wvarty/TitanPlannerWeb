# Phone and tablet

`spec/docs/13-mobile.md` is what was asked for. What there is, what proves it, and what is open.

Tests: `touch` is `packages/ui/test/touch.test.ts`, `touch-spec` is `apps/web/tests/touch.spec.ts`, `native` is `packages/ui/test/native.test.ts` and `apps/mobile/test/native.test.ts`,
`share` is `packages/outputs/test/share.test.ts`, `share-sitl` is `apps/desktop/test/share.sitl.test.ts`, `share-app` is `apps/desktop/tests/share.spec.ts`.

| Part | Proof | Open |
|---|---|---|
| Layout by the pointer and the shorter side; `Interface_Form` over it | touch, touch-spec | |
| Slide, ring, Go here, modes, Arm; a flight by touch alone | touch, touch-spec, `apps/web/tests/touch.sitl.spec.ts` (simulator) | A real aircraft |
| TitanLRS TX by USB: found, woken by a heartbeat, its speed | native, against a made-up module | A module on a phone. The Android project has not been compiled: it needs a JDK and the Android SDK |
| Joined to a laptop | share, share-sitl, share-app | Video has no test of its own (F-91) |
| The field: sun, gloves, heat, an hour's flight, the screen off | | All of it, on a phone |

## Known gaps

- The page from the laptop, for the browser of an iPhone or iPad: seen once in Chrome over http, up to the question whether to join. It runs in Safari on an iPhone (seen by its owner). No test covers it.
  Safari before 17 has no popovers (`components/layer.ts` stands in; a message there lies under a modal window).
  Maps that need a key or an address of one's own don't show there; the device's position and compass need https, so the direction to a lost aircraft doesn't work there.
- PLAN: the list goes on scrolling while a card is held at its lower edge (also with a mouse).
- The numeric keyboard of some phones has no minus.
- The least size of texts is set in the Titan HUD only.
- Built and not tested: Actions as tiles, the direction to an aircraft that isn't heard, the surface check read out loud, TOOLS on its side, the rows of SETUP on a tablet.
- While a device has control, the laptop's own windows can't command the aircraft. A mirror that may write, and the web server's guided commands from the laptop itself, still can.
- Video from the laptop: seen once in Chrome over http, H.264 and H.265 (`video/film.ts`). Not on an iPhone or iPad yet. Pictures that are sent out of order (B pictures) are not sorted there.
