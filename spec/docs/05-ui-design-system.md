# 05. UI design system

The look is defined by the mocks in `design/mocks/html/`. This document names the parts so they can be built once as components. Where this text and a mock's CSS differ, the mock wins; open the HTML and read the values.

Brief from the product owner: **clean, tight, modern, professional, readable, high quality. Used by military operators.** No decoration, no gradients on chrome, no playful shapes. Familiar in function to Mission Planner and Titan Planner users.

## Tokens

`design/tokens.json` and `design/tokens.css` hold both themes. Summary:

| Token | Dark | Light | Used for |
|---|---|---|---|
| `k` | `#040507` | `#D9DDE1` | Ground: behind everything and in the 6 px gaps between panels |
| `p1` | `#121518` | `#FFFFFF` | Panels, tab strips, top-bar chips |
| `p2` | `#1B1E22` | `#F0F3F5` | Cards, tiles, fields on a panel |
| `p3` | `#272B2F` | `#E1E4E8` | Buttons, fields on a card, pressed chips |
| `p4` | `#3B4046` | `#C0C5CB` | Outlines, tracks, the lit segment of a switch |
| `sep` | `#22262A` | `#D3D6DA` | Lines between rows |
| `t1` | `#FFFFFF` | `#0B0E12` | Primary text |
| `t2` | `#B2B8BF` | `#3A4048` | Secondary text |
| `t3` | `#8B9199` | `#5A6169` | Quiet text and captions (5.8:1 and 6.3:1 on panels) |
| `cy` | `#3CC8FF` | `#125FB3` | The one accent: links, focus, active tab underline, values you set |
| `sel` | `#00628E` | `#125FB3` | Selected row or menu item fill |
| `mg` | `#FF5FDC` | `#9A0088` | Navigation only: the active waypoint and leg on maps and HUD |
| `gn` | `#32D65C` | `#00792F` | Good, done, enabled |
| `yl` | `#FFD426` | `#7E5000` text, `#FFC400` fill | Caution |
| `rd` | `#FF4B3E` | `#C2181D` | Warning, Armed, Stop, Write Params |
| `vi` | `#B48CFF` | `#6F41C1` | Flown track, fifth plot line |

### Colour rules

1. **One accent.** Blue marks what you can press or have set, and focus. Selection is the same blue, deeper.
2. **Red, yellow and green are status only.** Red is also Armed, Stop and Write Params, as in TP.
3. **Magenta is navigation only**: the active waypoint and the leg being flown.
4. **On is green, off is grey.** The joystick chip is green when the joystick is enabled and grey when it is not.
5. **The main action on a surface is the brightest neutral** (a white button in dark theme, a black one in light), not a colour.
6. **Greys come from one cool ramp.** No other greys.
7. **Plot lines** take colours in this order: `cy`, `mg`, `gn`, `yl`, `vi`, `t1`.
8. **Titan orange (`#FF911B`) is not used in interface chrome.** It remains where TP's own charts use it.

### Left alone (not themed)

Since F-67 a theme can change these too, but for the map's imagery and the colors a person gives a tile: `docs/themes.md`.

- HUD sky (`#1747B8` to `#4A93F2`) and ground (`#8A5A2A` to `#4C3014`); symbology is white with a dark casing in both themes.
- Dashboard item colours: from TP's `Resources/DefaultQuickViewSettings.csv`. Users set them per item, as in TP.
- Map imagery.
- The chart line colours of the LRH dashboard and Link Stats, which follow TP.

## Type

- **Open Sans**, weights 400, 500, 600, 700, 800. Bundle the font files; do not load from a network.
- Body: 500, 13 px, line height 1.4. **Tabular numerals everywhere** (`font-variant-numeric: tabular-nums`) so changing numbers do not shift.
- Scale: 10 px (rail labels, uppercase, 700, tracked), 11 px (captions, tags), 12 px (tabs, small buttons), 13 px (body), 14, 15, 17, 20, 24 px (readouts), 16 px and 22 px (headings, 700).
- Numbers that are readings use weight 600; large readouts 500.
- Sentence case for labels. Uppercase only for rail labels, mode names, severity chips and HUD captions.

## Shape and size

| Part | Value |
|---|---|
| Panel radius | 6 px |
| Gap between panels | 6 px of ground colour |
| Button | 30 px high, radius 5 px, padding 0 12 px; small 26 px, radius 4 px; large 38 px |
| Icon button | 30 × 30 px |
| Field | 30 px high, radius 5 px |
| Top bar | 40 px high; its controls 28 px, radius 4 px |
| Left rail | 68 px wide; items 58 × 54 px |
| Tab strip | 32 px high (36 in the mocks; by the maintainer); active tab has a 2 px accent underline |
| Table row | 34 px; header row 30 px |
| Tag | 20 px high, radius 4 px, 11 px 700 |
| Severity chip | 50 × 18 px, radius 3 px, 10 px 700 uppercase |
| Menu | radius 6 px, padding 6 px, items 30 px, shadow |
| Window (dialog, pop-up) | radius 8 px, shadow, over a 58% black scrim when modal |
| Card | radius 6 px, padding 10 px 12 px 12 px, title 12.5 px 700 |
| Switch | 32 × 18 px |
| Tick box | 16 × 16 px, radius 3 px |

No borders on panels and cards; separation comes from the step in the grey ramp. Tables may have a 1 px outline in `p3`.

## Components to build

Build these in `packages/ui/components` first, each with a story showing every state in both themes. Screens are then assembled from them.

| Component | States | Mock to copy from |
|---|---|---|
| `Rail` | item, active item, theme switch, TOOLS | any board |
| `TopBar` | Armed/Disarmed chip, mode field, pinned modes, GPS chip, joystick chip, search button, connection chip | `Main`, `Caution`, `ConnNone` |
| `Button` | default, primary, accent, ghost, danger, small, large, disabled, busy | `Colour`, `Params` |
| `IconButton`, `Chip`, `Tag`, `SeverityChip`, `Dot` | | `Colour`, `Main` |
| `Field` (text, number with step and unit, drop-down, with unit switch) | rest, focus, changed-not-written, invalid, disabled | `Params`, `Planner`, `SetupBattery` |
| `Dropdown` and `Menu` | one list component for every drop-down and right-click menu (TP: "There is one drop-down list, whatever opens it") | `WinMenus`, `PlanMenu`, `FlyMenu` |
| `Tabs` | with a "+" to add hidden tabs, overflow into More | `Main`, `Size1024` |
| `Table` (virtualised) | header, row, selected row, current row, editable cell, sort, column resize, faded zeros | `Plan`, `Params`, `SetupServo` |
| `Tree` (page list) | section, page, selected, disabled-until-connected | `SetupFailsafe`, `Params` |
| `Card`, `Tile` | | `SetupBattery`, `Tools` |
| `Switch`, `TickBox`, `Segmented`, `Slider`, `ProgressBar` | | `Planner`, `SetupServo` |
| `Splitter` | slim bar with grip, accent while dragged; positions persist | `Main` |
| `Window` | modal with scrim, modeless, pop-out | `Search`, `WinOffline`, `Connect` |
| `Toast` | info, success, caution | `Params` |
| `ProgressWindow` | the one loading window for parameters, missions, logs, updates, firmware | `Connect` |
| `MapPill`, `MapDisc` | translucent controls floating on maps | `Main`, `Plan` |
| `Plot` | live and static, themed, plot-line order above | `FlyStatus`, `WinMultiPlot`, `Tuning` |
| `HUD` | see `06-screens.md` | `Main`, `Size*` |

Every control has a visible keyboard focus ring in the accent and an accessible name.

## Layout shell

```
┌──┬──────────────────────────────────────────────────────────────────┐
│  │ Top bar, 40 px                                                   │
│R ├──────────────────────────────────────────────┬───────────────────┤
│a │                                              │ Connection panel, │
│i │ Screen                                       │ 336 px, when open │
│l │                                              │                   │
└──┴──────────────────────────────────────────────┴───────────────────┘
```

- **Rail**, top to bottom: Titan Dynamics mark, FLY, PLAN, SETUP, CONFIG, SITL, HELP, then at the bottom the theme switch and TOOLS. Same names and order as TP's top menu (FLY is TP's DATA; SITL is TP's SIMULATION).
- **Top bar**, left to right: Armed or Disarmed chip; flight mode field (edged in the accent, opens the full mode list); pinned mode buttons (the mock groups them with a thin divider); GPS chip (TP's satellite icon, fix type coloured green or yellow, satellite count); joystick chip; a spacer; search button (magnifier, Ctrl+K); connection chip.
- The top bar is the same on every screen.

## Screen sizes

Mocks: `Size1920`, `Size1366`, `Size1024`, `Size1024Conn`, `SetupFailsafe-1024`, `Size800`. The standard boards are 1440 × 900.

| Window width | Behaviour |
|---|---|
| 1800 px and wider | FLY's HUD column is 720 px. Otherwise as drawn. |
| 1200 to 1799 px | As drawn. HUD column 600 px. |
| 900 to 1199 px | HUD column 480 px. Dashboard four tiles across. Tabs that do not fit go into a More menu. Side panels (Connection, inspectors) slide over the page instead of pushing it. Long pages scroll. |
| Under 900 px | One column. The rail becomes a bottom bar. Pinned modes fold into the mode field. |

Rules:

- **The HUD is redrawn for its size**, never stretched: scales, tapes and fonts are computed from the HUD's width and height (see `06`).
- Use container queries on panels, not only window-width media queries, because pop-out windows and splitters change a panel's size independently of the window.
- Minimum window size 800 × 600.
- Every split position persists (TP: "Split percentages on every divider persist across launches").
- An **Interface Size** setting (85% to 150%) scales the whole interface for high-density or distant screens. This is a proposal, listed in `11` as D-12.

## Motion

Motion says where something came from and where it went. Times and curves are in `theme/motion.css`, the mechanics in `theme/motion.ts`; a component uses those, not its own.

| What | How | Time |
|---|---|---|
| Menus, lists, popovers | grow out of the control they hang from; fade as they close | 160 ms in, 120 ms out |
| Windows, Search | come down a little into their place as they grow, never from the side; shrink and fade | 220 ms in, 150 ms out |
| Connection panel | pushes the page over as it slides in, and the page follows it out; under 1200 px it goes over the page | 320 ms in, 260 ms out |
| The pane under FLY's map | pushes the map up as it comes from the strip, and the map follows it down | 320 ms in, 260 ms out |
| Screens (the rail) | the new one fades in where it is: so much of the window is not to move | 170 ms |
| Screens, with Page transition animations on (General; `Interface_PageTransitions`: off until it is ticked, but in Glacier and Neon Dusk, whose `panels.screens.transition` has it on; a theme that is chosen brings its own. By the maintainer, 2026-12-26) | the one that leaves falls back a little and fades, as a picture of itself; the new one rises into its place from the end of the list it stands at, an eighth of its height (`motion.ts` turn). Not under a finger, nor where the browser keeps no picture | 400 ms in, 220 ms out |
| SETUP and CONFIG pages, FLY tabs | the new one fades in from the side it stands at in the list or strip, 14 px | 170 ms |
| What is chosen (rail, page list, tabs, segmented) | the mark slides to the next one | 220 ms |
| What changes its place (toasts, cards, tabs, Dashboard tiles) | slides there | 220 ms |
| Sections | open and close their height | 220 ms, 180 ms |
| Buttons | give under a press | 60 ms down, 120 ms up |
| Theme | the new colors spread from the press | 450 ms |

Rules:

- **Nothing waits for a movement.** What was closed is gone from the page at once and only its picture fades; a press goes to what is there now; focus moves at once.
- **Values never animate.** A number changes at once, and so does anything that shows the vehicle's state: the mode, arming, the HUD, level bars. Only a job's progress bar glides after its numbers (`motion.ts` useFill), which come in bursts many times a second, and fills up in the picture of its window where the job was over first: a CSS transition, started over by each, stands still.
- Movement is of position and opacity. Only what pushes the page over changes sizes as it goes, and the map and the HUD then size themselves in the same frame.
- **A page opens on the frame after the press, the first time too.** Pages are loaded with `components/lazy.ts`, not React's `lazy`, whose Suspense holds back a first opening for 300 ms.
- Nothing bounces, and nothing repeats except what warns or waits.
- Map zoom and follow ease as TP does.
- Respect `prefers-reduced-motion`: everything is there at once.

## Themes

- Dark is the default. Light is for sunlight. The rail's switch flips between them; the choice persists.
- Implement with CSS variables on `<html data-theme>`. No component may hard-code a colour outside the tokens, except the "left alone" list.
- Native title bars and scroll bars follow the theme (TP does this on Windows).
- Every screen must pass a contrast check in both themes: body text 4.5:1 or better, large readouts 3:1 or better.

## Icons

`design/icons/*.svg`: 24 × 24, 1.7 px stroke, round caps, `currentColor`. Three are special:

- `td-mark.svg`: the Titan Dynamics mark, redrawn from TP's `Resources/TD_MP.png`. Get the official vector from Titan Dynamics before release (D-13).
- `sat.svg`: the GPS icon, traced from TP's `Resources/gps.png`.
- `joy.svg`: the joystick icon, rebuilt from the outline in TP's `Controls/ToolStripJoystickButton.cs`, without the cable.

Vehicle icons on the 2D maps are TP's own pictures at TP's size (`planetracker.png` for planes, `quad2.png` for copters, ..., or the user's custom image), with its lines in its colors, fading out over their second half: `map/vehicle-markers.ts`. The 3D map has models of its own (`map3d/assets`).

## Language

- Use TP's words for features. Strings come from TP's `.resx` files, converted by `tools/resx-to-json` into `packages/i18n`, so the existing translations carry over (see `08`).
- New strings are written plainly: say what a control does, in sentence case, no jargon the user did not already know from TP.
