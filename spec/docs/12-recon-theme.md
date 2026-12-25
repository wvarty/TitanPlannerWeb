# 12. Recon: the third theme, and its HUD

A third theme for TP Web beside **Titan Dynamics** (`td`) and **Snipes** (`snipes`), for the theme engine on the `theme-engine`
branch (`docs/themes.md`). A military-style theme: black, white, and one high-visibility green. It brings a HUD of its own.

**The design is the mock of FLY, `recon-fly.png`, accepted 2026-12-24** (the units' dropdowns were added to it the same day). Where this text and the mock differ, the mock is right.
Everything else here carries that one frame through the rest of the app by its own rules.

## Files

In `spec/reference/recon-theme/`:

| File | |
|---|---|
| `recon-fly.png` | **The mock.** FLY at 1440 x 900. A drawing, with made-up flight data |
| `recon-fly.html` | The mock's own source, with `recon-mock-feed.png` and `recon-mock-map.jpg`. Its styles have every size and color of the mock to the pixel |
| `recon-hud.png`, `recon-hud.svg` | The mock's HUD at 2x, and its marks as vectors in a frame of 650 x 366. The positions in "The HUD" are from the SVG |
| `theme.json`, `theme.css` | The theme. Copy both to `packages/core/data/themes/recon/`. They resolve with the engine as it is (dark and light, every `LEGIBLE` check) |
| `recon-app-*.jpg` | **The running app in this theme**, built from the `theme-engine` working tree of 2026-12-24 with a made-up vehicle: `fly`, `plan`, `setup`, `parameters`, `settings`, `search`, `connection`, and `settings-light`, `plan-light`. They show what the theme file gives on the screens the mock does not have |
| `recon-hud-plain.png` | The HUD with no picture behind it |

The `recon-app-*` pictures were made with stand-ins for E1, E2, E5, E8 and E9 below and for the fonts, and with the imagery's
tone of E4, so they show the app as it is once those are in. E6, E7 and E10 are not in them, and their HUD is still Titan's: the
Recon HUD is not built. Their dashboard has three tiles in a row where the mock has four: that is the engine's own choice for the
tiles' shape, and stays.

The theme's id is `recon` and its name "Recon". Renaming is the folder, `name`, and the HUD view's id.

## The rules

1. **Three colors.** Black grounds, white text and marks, and one green, `#C8F031` ("signal").
2. **Green is for what is live, what is commanded, and what acts.** Armed. The link that is up (the dot beside the vehicle's name).
   The screen that is open. The leg being flown, the waypoint it goes to, and that waypoint's figure wherever it is shown. Where the
   autopilot steers (the HUD's bugs). Writing to the vehicle. A tick, a switch that is on, a link, a unit that can be changed, the main button of a form.
3. **Healthy is not a color**, but for the HUD's top row (the link, the heading, the battery's voltage), which is signal while nothing is
   wrong with it. What is fine is white: `RTK 18`, `LINK 100%`, a battery that is full. Amber (`#FFB224`) is a
   caution and red (`#FF453A`) a warning, and they appear only then.
4. **What is chosen is gray.** A selected row, the open segment of a segmented control, the open screen's ground in the rail: a
   step of gray, never the green.
5. **Flat and square.** No blur, no glow, no gradients, no outlines on dark. Corners are 2 px. Depth is steps of gray on black.
6. **One face.** Barlow for the interface, its semi-condensed cut for figures and the HUD. Labels are sentence case as the app has
   them; nothing is put in capitals for effect.
7. **The picture is calmer than what is drawn on it.** The map's imagery is toned down; the HUD's picture is gray.

## The palette

| Name | Value | |
|---|---|---|
| signal | `#C8F031` | the accent in dark |
| signalDeep | `#476000` | the accent in light, where signal can't be read on white (1.3:1) |
| amber, red | `#FFB224`, `#FF453A` | caution, warning |
| black | `#050606` | the window |
| (panel) | `#0A0B0C` | a panel: all but black, so that plates stand on it |
| plate | `#121416` | cards, dashboard tiles, tab strips, menus, windows |
| steel | `#1B1E21` | controls: fields, buttons, chips, the open screen's ground in the rail |
| edge | `#33383D` | pressed and chosen; tracks |
| mist, slate | `#A9AFB5`, `#7C838A` | secondary and tertiary text |

Contrast as the engine measures it, dark / light: primary text on a panel 19.7 / 19.6; secondary 8.9 / 10.5; tertiary on a card
4.8 / 5.7; the accent on a card 14.0 / 6.5; text on the accent 16.0 / 7.1; warning on a card 5.4 / 5.5.

## The parts of the interface

What each looks like in Recon, and what makes it so. "css" is a rule in `theme.css`; E-numbers are in "What the engine needs".

| Part | In Recon | From |
|---|---|---|
| Window | `#050606`, 6 px between panels | `surface.window`, `space.gutter` |
| Top bar | on the window; chips 28 px high | |
| Chip (mode, GPS, search, vehicle) | steel, 2 px corners, text 600; edge on hover and while its panel is open | css: a chip's ground is `surface.control` (the app's is the panel's) |
| Flight mode chip | as any chip: no outline | css |
| **Armed** | signal, black text 700 | E1 |
| Disarmed | an outline of 1.5 px in slate | E1 |
| **Armed, in the Connection panel** | the same: a signal tag with black text, never red | E1 |
| Vehicle's dot | signal while its link is up; amber while one must be chosen; red when lost | E1 (`status.connected`) |
| Rail | on the window; an item is its icon over its name in mist; the open one has a steel ground, white name and a signal icon | `nav.*`, css |
| Panel | `#0A0B0C`, 2 px corners, no outline, title 700 | `surface.panel`, `radius.panel` |
| Card | plate, 2 px corners, no outline; the one in use has a signal line of 1.5 px | `surface.card`; `Card.css` |
| Tabs | a plate strip; names 13 px 600 in mist, white when open or under the pointer; the open one has a signal line of 2 px under it | css; `Tabs.css` |
| Segmented | a track of the panel's ground with names in mist; the chosen segment is edge with white text, in its accent variant too | css (rule 4) |
| Button | steel, white text 600, 30 px high, 2 px corners | `button.*` |
| Main button | signal with black text | `button.primary` |
| Danger button | red with black text | `status.warning` |
| Link button | signal text, no ground | `accent.color` |
| Field, select | steel on a card, plate on a panel; 30 px; unit in mist at its end; focus is a signal outline of 2 px | `surface.*`, `Field.css` |
| Checkbox | steel box of 16 px; ticked: signal with a black tick | `accent.*` |
| Switch | edge track; on: signal with a black knob | `switch.*` |
| Tag | steel with mist text; good: white with black; caution: amber; warning: red; active: signal | `status.*` |
| Row | 34 px, a line of `#1F2326` under it; selected: `#2E3338` with white text; a changed value in signal | `selection.*` |
| Tree (SETUP's list) | names in mist; the open one white 600 on steel with a signal bar of 3 px at its left | `Tree.css` |
| Menu, select's list | plate, a hairline of `#2A2E32` and a shadow; the item under the keys is `#2E3338` | `menu.*`, `shadow.menu` |
| Window (dialog, Search) | plate, 3 px corners, the same hairline; the scrim is the base's | `surface.float`, `shadow.window` |
| Toast, tooltip | steel, the hairline | `toast.*`, `surface.raised` |
| Progress bar, slider | white on edge | `accent.bar` |
| What floats over a map | `rgba(13,15,16,0.94)`, no blur, no outline; a pressed map button is white with black | `glass.*`, `mapButton.*` |

### The dashboard

As the mock, and the part of it to keep exactly: plates on black with 2 px between them, no corners, no outline.

| In a tile | |
|---|---|
| Label | top left, `text.secondary`, 500 |
| Unit | top right. One that can be changed is a dropdown: **signal**, 600, with a small chevron after it. One that can't is `text.tertiary`, 500 |
| Figure | white, Barlow Semi Condensed 600, under the label |
| Trend | **beside the figure**, at its right and on its baseline: a line of 1.5 px in `text.tertiary`, with no fill under it and no dot at its end |
| Bar | at the foot, 3 px: white on `surface.strong`, with a mark of 1 px at zero where the range has one |

`tile`: `align: start`, `unit: label`, `range: bar`, `numbers: alike`, `level: number`, `columns: 0`. `dashboard`: gap 2 px, no
padding, no corners, no edge, `trend` 0.45, `trendArea` 0, `trendDot` 0.

- After the dashboard's Reset every figure is white but the distance to the waypoint, in signal (E2). Colors the tiles had before stay. Past a caution or warning level the figure alone takes amber or red.
- **The highlighter accents**: the units' dropdowns, and the figure of a tile about the active waypoint (Distance to WP in the
  mock, E7). Nothing else in a tile is signal.
- The engine writes a unit in brackets where there is no other to choose, and sizes the label by the tile. Both stay.

### The map

Everything here is in the mock, and all of it is the theme's to set: the theme engine has to let a theme change the vehicle's
picture, the waypoints' shape, and the styles of the mission's strip and the zoom (E5, E8, E9, E10).

| On the map | In Recon | From |
|---|---|---|
| **Imagery** | **desaturated and dimmed**, so that what is drawn on it stands out: saturation -0.55, contrast +0.1, brightness to 0.8, on the tiles themselves | E4 |
| **The vehicle** | **an arrow**: white, edged in black 2 px with round joins, 40 px, turned to the heading. The path, about its middle: `M0 -17 L12 14 L0 7 L-12 14 Z`. A picture the person chose themselves (`custom_aircraft_icon_image`) still comes first | E8 |
| Direction lines | heading white; to the target and the autopilot's bearing signal; the GPS's course mist | `map.vehicle.*` |
| Route | white, 2.25 px, cased in black at 70% | `map.route.*` |
| Leg being flown | signal, 3 px, from the vehicle to the active waypoint | `map.route.active` |
| Legs already flown | mist | E6 |
| **Waypoint** | **a square** of 22 px with 2 px corners and a black edge of 1.5 px, its number in 700: white with black. Flown: `#2A2E32` with white. The active one: signal with black. Home: the same square with H | E5, `map.waypoint.*` |
| **Mission strip** | a plate of 34 px over the map's top. `Mission` in mist; a line of 2 px in `#4A5056`, its flown part signal; **square marks** of 14 px with 1 px corners in the waypoints' own colors (flown `#2A2E32` with white, next signal with black, ahead white with black); the vehicle's place a white triangle pointing along the line; then flown / total distance in white 600 | E9 |
| Map buttons | squares with 2 px corners, `rgba(13,15,16,0.94)`; the one that is on is white with black | `glass.*`, `radius.medium` |
| **Zoom** | a rail in a plate with 2 px corners, not a pill: a line of 2 px in `#4A5056`, and a knob that is a white bar of 14 x 6 with 1 px corners | E10 |
| Notice (GCS GPS invalid), coordinates, scale | plates of 30 px with 2 px corners; the scale is a white line with ends, its length beside it | `glass.*` |
| Fences | amber; exclusions and what is enforced red; no glow | `map.fence.*` |
| Polygons, measures, rally points | white; rally points black with white | `map.*` |

### The screens

| Screen | Picture | Notes |
|---|---|---|
| FLY | `recon-fly.png` (the mock), `recon-app-fly.jpg` | |
| FLY, Connection panel | `recon-app-connection.jpg` | The panel is `#0A0B0C` with a hairline at its left. The vehicle's card has the signal line; its Armed tag is signal as the top bar's |
| PLAN | `recon-app-plan.jpg` | Load, Save, Find and Read are steel. **Write is signal**: it commands the vehicle. The terrain profile's line is signal; what is outside the fence is red |
| PLAN, the waypoints | the same | **The waypoints are cards** (`plan/PlanList.tsx`, `.wp-card`), one under the other: a plate with 4 px corners, its number, its command, its altitude and frame on one line. The current one is open, with its other values under that line, a signal line of 1.5 px around it, and its number signal with black. One that is picked on the map is tinted 16% signal. A card's number is a square as the map's waypoints (E5) |
| SETUP | `recon-app-setup.jpg`, `recon-app-parameters.jpg` | The card being worked on has the signal line. Write Params is a danger button |
| SETTINGS | `recon-app-settings.jpg` | |
| Search | `recon-app-search.jpg` | The chosen result is gray; values that were set, and Write, are signal |

## `theme.css`

By the parts' names (`docs/themes.md`), none by a class:

1. The open screen's icon in the rail is the accent.
2. A chip that is not the arming one has `surface.control` for its ground, and `surface.strong` under the pointer or while open.
3. The flight mode's chip has no outline.
4. A strip of tabs has `surface.card` for its ground; its names are 13 px in `text.secondary`, and `text.primary` when open or under the pointer.
5. The chosen segment of a segmented control is `surface.strong` with `text.primary`, in every variant.
6. A unit that can be changed (the button in a tile's label) is the accent, 600.
7. A tile's figure is in Barlow Semi Condensed. This one goes when E3 is in.
8. The mission strip's line, marks and vehicle, and the zoom's rail and knob, as "The map" has them. These name parts that
   come with E9 and E10, and do nothing until then.

Rule 2 leaves out `[data-guard]`: a theme's styles lie over the app's whatever their weight, and would take the Armed chip's color.

## What the engine needs

The theme file is valid today. These are what the mock has and nothing in the engine reaches yet. E1 to E7 are tokens in
`base/theme.json` whose base value changes nothing for `td` and `snipes`; then `node tools/themes/schema.ts`; then Recon's value in
its `theme.json`. E8 is a key of the theme's file, and E9 and E10 are names for parts, so that a theme's own styles can reach them.
**A theme has to be able to tone the map's imagery and to change the vehicle's picture, the waypoints' shape, and the mission
strip's and the zoom's styles: E4, E5 and E8 to E10 are as much a part of this build as the colors.**

| # | Token (base's value) | Recon | Where |
|---|---|---|---|
| E1 | `status.armed` (`{status.warning}`), `text.onArmed` (`{text.onStatus}`), `status.disarmed` (`{status.warning}`), `status.connected` (`{status.good}`); in `dark` and `light` | `{accent.color}`, `{accent.text}`, `{text.tertiary}`, `{accent.color}` | `shell/Shell.css`: `.top .armed`, its `:hover`, and `.top .disarmed` have `var(--rd)` and `var(--on)`. The Armed tag in the Connection panel (`Tag tone="bad"`). The dot in the vehicle's chip (`shell/TopBar.tsx`, `<Dot tone="good">`) and the links' dots in the Connection panel. Add `['text.onArmed', 'status.armed', 3]` and `['status.disarmed', 'surface.window', 3]` to `LEGIBLE` in `core/src/theme/resolve.ts` |
| E2 | `dashboard.resetColors` (none) | `default` `""` | what the dashboard's Reset writes into its tiles. A theme never changes a tile's color as it is drawn: the person's stays in every theme |
| E3 | `font.figures` (`{font.body}`) | `'Barlow Semi Condensed', 'Barlow', sans-serif` | the tile's figure (`.dash .num`); `widthOf` in `fly/dashboard/arrange.ts` for `'number'`, which measures in the body's face today; the Recon HUD |
| E4 | **The desaturated map.** `map.imagery.saturation` (`0`), `map.imagery.contrast` (`0`), `map.imagery.brightness` (`1`) | `-0.55`, `0.1`, `0.8`, in dark and in light | `map/MapView.tsx`, `providerStyle`: the raster layers' paint has only `raster-fade-duration`. These are MapLibre's `raster-saturation`, `raster-contrast` and `raster-brightness-max` on every imagery layer of every provider, set again with `setPaintProperty` when the theme changes, so that the map is not loaded anew. It is done on the tiles' own layer and not by a layer or a filter over the map: the route, the fences and the marks are drawn in the same canvas and must keep their colors. Every map of the app that `providerStyle` makes has it (FLY, PLAN, the windows' maps). The 3D map is not toned in this build. The pictures were made with these values |
| E5 | `map.waypoint.radius` (`50%`) | `2px` | **The waypoints' shape.** `map/MapView.css`, `.wpm`; the number on a waypoint's card, `.wp-card .num` in `plan/plan.css` (10 px today); the terrain profile's marks |
| E6 | `map.route.done` (`{map.route.line}`) | `{palette.mist}` | the legs before the active waypoint, on FLY's map |
| E7 | dropped | | Dist to WP is in the text's color, as the other tiles (E2) |
| E8 | **The vehicle's picture.** In the theme's file, beside `tile` and `hud`: `"map": { "vehicle": "picture" }`, or `"arrow"`. Tokens `map.vehicle.arrow` (`#FFFFFF`), `map.vehicle.arrowEdge` (`#000000`), `map.vehicle.arrowSize` (`40`) | `"vehicle": "arrow"` | `core/src/theme/format.ts` (the schema, as `tileSchema`), `resolve.ts` and `useLook` in `theme/theme.ts` (as `tile` and `hud` are carried); `map/VehicleLayer.tsx` and `map/vehicle-markers.ts`, which draw a frame's PNG today: with `arrow` they draw the path of "The map" in the tokens' colors, for every frame, turned as the picture is. The person's own picture comes first. The 3D map's vehicle is not changed |
| E9 | **The mission strip's parts.** `data-part="mission-strip"` on `.fly-progress`, `mission-line` on its `.line`, `mission-mark` on each `b` with `data-state="done"`, `"next"` or `"ahead"`, `mission-vehicle` on its `em` | rules in `theme.css` | `fly/fly.css` and the component that draws `.fly-progress`. Add the names to the list in `docs/themes.md`. Its marks' corners are E5's |
| E10 | **The zoom's parts.** `data-part="map-zoom"` on `.map .zoom`, `map-zoom-knob` on its knob (`.rail i`); the rail's line as wide as `map.zoom.line` (`4px`) | rules in `theme.css`; `2px` | `map/MapView.css`, which has a corner of 18 px and a round knob written in |

**Fonts**: Barlow 500, 600, 700 and Barlow Semi Condensed 600, 700 (latin, woff2, SIL Open Font License 1.1; the files are in the
`@fontsource/barlow` and `@fontsource/barlow-semi-condensed` packages) into `packages/ui/src/theme/fonts` with the license's text,
and an `@font-face` for each in `theme/base.css` beside Open Sans. Until then Recon falls back to Open Sans by its `font.body`.

`packages/ui/test/theme-names.test.ts` must still pass: no color written into the interface, no code that asks which theme it is.

## The HUD

**A HUD of its own, as Snipes is**: a fourth entry in `hudViews` (`fly/hud/views.ts`), in the HUD's menu under every theme, and
the one the Recon theme starts with (`"hud": { "view": "recon" }`). Drawn on the HUD's canvas as the others:

- `HudStyle` gains `'recon'` (`hud/data.ts`); `painters` gains `recon: drawRecon` (`hud/draw.ts`).
- `hud/recon/index.ts` has `drawRecon`, with the signature of `drawSnipes`; `hud/recon/geometry.ts` has what can be tested without
  a canvas, as Snipes has.
- `reconColors()` in `hud/look.ts`, from `hud.recon.*`.
- The view: `id: 'recon'`, `label: 'Recon'`, `View: Hud`, its options as Snipes' entry with `style: 'recon'` and `reconColors()`,
  and a menu with the 3D Ground Mesh item and HUD Items (all but AOA, which it doesn't draw). No Alt Ground Color, no Font Size.
- Tests beside `packages/ui/test/hud-snipes.test.ts`.

It is the same in dark and in light: it is an instrument.

**Under another theme it is in that theme's HUD colors** (by the maintainer, `11-decisions-needed.md` F-74): the dark picture and the
signal color are the Recon theme's, and under Titan Dynamics, Snipes or any other the same marks are drawn in `hud.text`, `hud.target`
and that theme's sky and ground. So `base` has `hud.recon.*` as references to the theme's own HUD tokens, and the Recon theme's file has
the values below.

**The waypoint in the picture.** What the vehicle flies to is held in the scene, as in the mock: the waypoint in Auto (`WP 3`), where
Guided was sent, and home on the way back; `fly/hud/destination.ts` says where it is from the vehicle. Four corners of a square 17 from
its middle with arms of 8, 2 px, a point of r 2, and its name (14 px, 700) over the range (14 px, 600) at 24 to its right, or left where
the scale is, all in `hud.recon.target`. It stays until it is off the picture, 5 m away, or no longer what is flown to. Over video it lies right only as far as
the camera looks along the nose and sees 52 degrees across. The other styles have none.

### Tokens, under `hud.recon`

| Token | In the Recon theme | In `base`, for every other | |
|---|---|---|---|
| `text` | `#FFFFFF` | `{hud.text}` | every mark and text |
| `target` | `#C8F031` (`palette.signal`) | `{hud.target}` | what is commanded |
| `casing` | `rgba(0,0,0,0.55)` | `{hud.outline}` | under every line |
| `textCasing` | `rgba(0,0,0,0.6)` | `{hud.outline}` | under every text |
| `caution`, `warning` | `#FFB224`, `#FF453A` | `{hud.titan.caution}`, `{hud.titan.warning}` | |
| `skyTop`, `skyBottom` | `#0B0C0D`, `#2A2D30` | `{hud.skyTop}`, `{hud.skyBottom}` | the plain picture |
| `groundTop`, `groundBottom` | `#232628`, `#0D0E0F` | `{hud.groundTop}`, `{hud.groundBottom}` | the plain picture |
| `grid` | `0.3` | `0.3` | the grid's strength on the plain picture |

`LEGIBLE` has `['hud.recon.warning', 'hud.recon.textCasing', 2.5, 'hud.recon.groundTop']`: what warns is told from the casing its text
has, on the ground it is drawn on, as Titan's from its outline. (It was the warning on the ground at 3, which a theme with a ground in
color can't meet and needn't: the text is cased.)

### The picture behind it

1. **The video**, where the HUD has one (`video/HudBackground.tsx`). Unlike the other views, Recon keeps its horizon and ladder
   over video: they are marks, and only the fills are left out.
2. **The plain picture**, `recon-hud-plain.png`: sky and ground from the tokens, each a gradient from the horizon outward, and on
   the ground a grid of its own, `groundLines()` in `hud/recon/geometry.ts`, in `text` at `grid`: as a camera sees it, up to the horizon,
   where it fades out.

The mock's picture is neither: it is the 3D map's terrain and imagery seen from the vehicle, in gray, as a sensor shows it. That is
a later piece of work (`map3d/engine.ts` can draw from a vehicle's place and attitude). Build the HUD so that a picture can be put
behind it without changing a mark.

### Scale and projection

The reference frame is 650 x 366, with `cx = W / 2`, `cy = H / 2`. `s = clamp(min(width / 650, height / 366), 0.55, 2.2)`, and the
frame is `width / s` by `height / s`: the corners' texts stay 16 from their own edges, and what is about the center stays about it.

Marks of the world (the horizon, the ladder, and the waypoint) are projected as a camera sees them, so that they lie
on a picture: `F = (W / 2) / tan(fov / 2)` with `fov` 52 degrees, or the camera's own where the video says it; an elevation `e`
above the nose is at `y = -F * tan(e - pitch)` from the center, turned by `-roll` about it; a bearing `b` is at
`x = F * tan(b - heading)`. Export this from `hud/recon/geometry.ts`. The heading tape and the two scales are linear.

A line is 1.5 px in `text` over `casing` 1.6 px wider; the vehicle's mark is 2 px. A text is `font.figures`, weight 600 unless
said, in `text` over `textCasing` 2.6 px wide with round joins. Nothing has a box or a plate.

### The marks

| Mark | Geometry |
|---|---|
| Horizon | two lines on the projected horizon, from 54 to 196 each side of the center. The middle is open for the vehicle's mark |
| Ladder | every 10 degrees but 0: a line each side from 62 to 104, dashed 8 4 under the horizon, a 6 px end toward the horizon at its outer end, and its figure (12 px) 7 beyond that. Kept to x 118 to 532 and y 52 to 288; a line that edge would cut is left out whole |
| Vehicle | fixed at the center: wings from 34 to 12 each side, and a W between them through (-12, 0) (-6, 7) (0, 0) (6, 7) (12, 0) |
| Heading | a tape on y 33 at 4.6 px a degree, 150 each side. Ticks up every 5 degrees, 8 px at the tens and 5 between, none within 24 of the center. Figures (12 px, three digits; N E S W at the cardinals) on a baseline of y 20 at the tens, none within 30 of the center. The heading itself in the gap: 24 px, baseline y 29, three digits |
| Heading bug | a filled triangle in `target` under the tape, (-5, 43) (0, 36) (5, 43), at `targetHeading`, kept at the tape's ends when beyond them. Only while connected |
| Speed | left, on the margin: `IAS` and the unit (12 px, baseline cy - 24); the airspeed (32 px, baseline cy + 10); `GS` and the ground speed (13 px, baseline cy + 30) |
| Altitude | right, the same mirrored and right-aligned: `ALT` and the unit; the altitude; `VS` and the climb with its sign |
| Scales | beside each figure, 78 in from the margin (x 94 and x 556): ticks only, no line. 11 px a step, a step being the smallest of 1, 5, 10, 50 that puts the value under 40 steps. Every fifth tick is 10 px and the others 5, toward the center, within 66 of cy. A white filled triangle on the figure's side points at the value: (3, 0) (9, -4.5) (9, 4.5) out from the scale. A filled triangle in `target` on the center's side, (13, 0) (20, -5) (20, 5), is at `targetSpeed` or `targetAlt`, kept at the scale's ends |
| Bank | at the foot, about (cx, cy + 8) with a radius of 112: ticks outward at 0, 10, 20, 30 and 45 degrees each way from straight down, 9 px at 0 and 30 and 5 at the rest. A white filled triangle inside it at the roll, its point at 109 and its base at 100, 3.2 degrees each way; kept within 50 degrees |
| Mode | the flight mode in capitals, 18 px, 700, centered, baseline H - 16 |

### The corners

Rows of 13 px on the margin of 16, 17 apart. The top rows' baselines are 29 and 46; the bottom rows' H - 31 and H - 14.

| Corner | Rows |
|---|---|
| Top left | `LINK` and the link's quality; the GPS's fix and satellites (`RTK 18`, `3D 12`, `NO FIX`) |
| Top right | the battery's voltage; its percent |
| Bottom left | `ETA m:ss`, as Titan's HUD has it (`hud/titan/corners.ts`, by the rule in `hud/titan/rules.ts`); `XTE` and the cross-track error. The person's own readouts (`items`) above them, three at most |
| Bottom right | `HOME` and the distance; `WIND` as direction / speed |

`EKF` and `VIBE` are not there while they are fine, as in the mock. At a caution or worse each is a row of its own under the GPS's,
in that color, and is the mark that opens its window (zones `ekf`, `vibe`).

### Color, and what must be seen

White, but:

| What | Amber | Red |
|---|---|---|
| The airspeed | | `lowAirspeed` |
| `GS` | | `lowGroundspeed` |
| The battery's rows | `batteryLevel` low | critical |
| `LINK` | under 80% | under 50% |
| The GPS's row | | less than a 3D fix |
| `EKF`, `VIBE` | by `ekfLevel` and `vibeLevel` of `hud/snipes/geometry.ts` | the same |

Over the vehicle's mark, centered, 18 px, 700, on a baseline of cy - 58 and going up by 22: `FAILSAFE` in red; `DISARMED` (or
`SAFE`) in white while it is; `ARMED` in `target` for 8 s after arming (`armedAt`); the autopilot's message in capitals while its
severity is 4 or less, red at 3 or less and amber at 4. With bad attitude data, `ATTITUDE INVALID` in red.

With the link lost (`lost`) every mark is `hud.lost`. With nothing connected the scales, the bugs and the corners are left out, and
`NO LINK` is where `DISARMED` would be, at 70%.

Zones: `gps1` on the GPS's row; `ekf` and `vibe` on theirs when shown; `prearm` on `DISARMED` while the pre-arm checks fail.
`hide` leaves out the parts it names, as in Snipes: `heading`, `speed`, `altitude`, `attitude` (horizon, ladder, vehicle, bank),
`xtrack`, `link`, `battery`, `gps`, `vibe`, `ekf`, `prearm`, `wp` (the ETA), `wind`.

## Light

Every theme has a light side. Recon's is in `theme.json` and in `recon-app-settings-light.jpg` and `recon-app-plan-light.jpg`:
white panels on `#D6D9DB`, text of `#0A0C0D`, and the accent as `#476000`. What is filled (Armed, the main button, Write, a tick)
is that green with white on it. A selected row is `#2E3338` with white text, as in dark; what floats over a map is white. The
HUD does not change.

## Order of work

1. `theme.json` and `theme.css` into `packages/core/data/themes/recon/`. Recon is in the Theme list and already close to the pictures.
2. The fonts.
3. E1 to E10, each with Recon's value in its `theme.json`. Take rule 7 out of `theme.css` with E3.
4. The HUD: on the plain picture, then over video.

Done when:

- `corepack pnpm check`, `test:e2e` and `test:sitl` pass (AGENTS.md: no test opens a window or leaves a process behind).
- `resolveTheme('recon', …)` gives no error in dark or light.
- FLY at 1440 x 900 with `?fake=1` in Recon, dark, agrees with `recon-fly.png` in its colors, corners, type, tiles (the units'
  dropdowns and the trend beside the figure among them), top bar, rail and map, but for what "Open" lists.
- PLAN, SETUP, SETTINGS, Search and the Connection panel agree with their `recon-app-*.jpg`.
- The map's imagery is desaturated in Recon, on FLY and on PLAN, and as it was in `td` and `snipes`; the route and the fences keep their colors.
- On the map the vehicle is the arrow, the waypoints and the mission strip's marks are squares, and the zoom is a rail with a bar.
- Armed is signal in the top bar and in the Connection panel.
- The HUD agrees with `recon-hud.svg` mark for mark at 650 x 366.
- `td` and `snipes` look as they did.

## Open

Two places where the app will not be the mock, each left as the app has it:

- **Tile labels.** The mock's are sentence case and never cut; the app's are TP's names ("Ground Speed"), and the engine cuts a
  long one where the unit shares its row.
- **The HUD's picture.** The mock's gray terrain is the later piece of work above. Until then, without video, it is the plain picture.
