# Themes

A theme says how the interface looks: colors, sizes, corners, times, how the side panels behave, how a dashboard tile is put together
and which HUD shows. It doesn't move what is on a screen or take anything away. Every theme has a dark and a light side; which one shows
is the person's (`ui_theme`: dark, light or system).

Six come with the app, in `packages/core/data/themes`: **Titan Dynamics** (`td`, the standard one), **Snipes** (`snipes`), **Recon**
(`recon`, `spec/docs/12-recon-theme.md`), **Burnt Kermit** (`burnt-kermit`), which is Mission Planner's own: the colors of its
`BurntKermit.mpsystheme`, its lime buttons (`MyButton.cs`), the Legacy HUD and a tile as a number under its name; and two that are Titan
Dynamics in other colors, with its HUD and its panels: **Glacier**
(`glacier`), an electric aqua on deep teal with lime for what is being flown, and **Neon Dusk** (`neon-dusk`), magenta, cyan and violet
with a sky at dusk in the HUD. Both have glows on their dark side (`theme.css`), condensed figures and their own colors for the dashboard's
Reset. In both, what warns keeps its red, far from the accent round
the wheel of hues, which a test holds them to. All extend `base`, which has a value for every token and isn't in the list. The app knows no
theme by its name.

## Adding one

SETTINGS > Appearance > **Open Folder** opens `themes` in the data folder (`Documents/TitanPlanner/themes`). A theme is a
folder there:

```
themes/
  theme.schema.json     put there by the app: an editor offers every token by it
  night-shift/
    theme.json
    theme.css           optional
```

or a single file, `night-shift.json`. The name of the folder is the theme's id: small letters, digits and hyphens. It is in the Theme list
at once, and the app follows its files as they are saved. One with a mistake in it says what and where, and the last good one stays.

```json
{
  "$schema": "../theme.schema.json",
  "version": 1,
  "name": "Night Shift",
  "extends": "td",
  "tokens": {
    "palette": { "red": "#E0483A" },
    "dashboard": { "gap": "2px", "radius": "0px" },
    "map": { "route": { "line": "{palette.red}", "width": 3 } }
  },
  "dark": { "accent": { "color": "{palette.red}", "text": "#000000" } },
  "light": { "accent": { "color": "#A32A1E", "text": "#FFFFFF" } },
  "panels": { "connection": { "mode": "push" } }
}
```

## theme.json

| Key | |
|---|---|
| `version` | 1 |
| `name` | in the Theme list |
| `extends` | another theme's id. Without it, `base` |
| `order` | its place in the Theme list, the least first. Without it, after those that have one, by its name. The standard theme is always first, and a person's own themes come after the app's |
| `tokens` | for both sides |
| `dark`, `light` | for one side, over `tokens`. A theme has both, in itself or from a theme it extends other than `base` |
| `panels` | `nav`: `mode` and `reveal`; `connection`: `mode`; each with `when` |
| `tile` | `align`: `start`, `center`; `unit`: beside the `number` or the `label`; `range`: a tile's `bar`, or `none`; `numbers`: `alike` in all tiles, or each as large as it `fit`s; `level`: past a level the whole `tile` has its color, or the `number` alone; `columns`: the most in a row, 0 for as many as fit best; `trend`: the last minute's line `behind` the number, or a small one `beside` it. Which tiles there are is the person's, the same in every theme |
| `dashboard` | `resetColors`: the colors the dashboard's Reset gives its tiles, by the tile's value (`wp_dist`), `default` for the rest: a color, a color's token, or `""` for the text's. Without it, the ones the dashboard starts with. No theme changes the color of a tile that is there |
| `map` | `vehicle`: its frame's `picture`, or an `arrow` (`map.vehicle.arrow`, `arrowEdge`, `arrowSize`). A picture the person chose goes before both. The 2D maps |
| `hud` | `view`: `titan`, `snipes`, `recon`, `legacy` |
| `hidden` | not in the list: only for others to extend |

**Tokens** are colors, lengths (`"6px"`), times (`"0.2s"`), numbers and shadows. `packages/core/data/themes/base/theme.json` has them all with
their values. A value can be another token, `"{accent.color}"`, or its color at an opacity, `"{accent.color / 40%}"`. `palette` is the
theme's own: put any color there under a name of yours. Its colors are for the tokens to refer to and are no variables in `theme.css`:
name a token that has the color there. What refers to a token you change changes with it, so `accent.color` alone goes a long way.

**Some that do more than color.** `font.figures`: the dashboard's numbers and Recon's HUD. The fonts there are: Open Sans, Barlow and Barlow
Semi Condensed. `map.imagery`: the pictures of the 2D maps and of the 3D map's ground toned down (`saturation` and `contrast` -1 to 1, `brightness` 0 to 1), and nothing that is drawn
on them. `map.sky3d`: the 3D map's sky, half way to white, and the haze over what is far. `map.waypoint.radius`: the corners of waypoints, wherever one is shown. `map.route.active`: the dashed line from the vehicle to the waypoint it flies to, in Auto. `map.route.done` and `map.route.flown`: the legs before that waypoint's, and
what is behind the vehicle of its own leg. `dashboard.numberMax`: the largest a number gets.

**Panels.** The person's Auto hide left panel when connected in SETTINGS goes before `nav` until another theme is chosen. `mode` is `push`, where the page makes room, or `overlay`, where the panel lies over it. `reveal` is `always`, or `hover`: hidden
until the mouse or the keyboard asks for it. `when` has other values for while something is so: `connected`, `armed`, `narrow` (a window under
1200 px). Where several are so, the later in that order wins. A window under 900 px has the screens along its foot whatever the theme says.

**The HUD.** Choosing a theme sets the HUD's style to its `view`. A style chosen afterwards in the HUD's menu stays until a theme is chosen again; so does the one that
was set, when `view` is changed in the theme's file.

## theme.css

For what no token has. It goes over the app's own styles without having to be more particular than they are. Use the parts' names,
which stay as they are; class names are the app's own and can change.

```css
[data-part="tile"][data-level="warning"] { border-radius: 0 }
[data-part="app"][data-armed] [data-part="topbar"] { background: var(--tk-status-warning) }
```

Parts: `app` (with `data-connected`, `data-armed`), `topbar`, `nav`, `nav-item`, `connection`, `panel`, `panel-title`, `card`, `row`, `button`
(with `data-variant`), `icon-button`, `map-button`, `chip`, `pill`, `tag`, `field`, `select`, `checkbox`, `segmented`, `tabs`, `menu`, `menu-item`,
`popover`, `tooltip`, `dialog`, `dialog-title`, `toast` (with `data-tone`), `dashboard`, `tile` (with `data-level`), `tile-label`, `tile-value`,
`tile-bar`, `tile-trend`, `hud`, `waypoint` (with `data-state`: `active`, `done`), `mission-strip`, `mission-line`, `mission-mark` (with `data-state`: `done`,
`next`, `ahead`), `mission-vehicle`, `map-zoom`, `map-zoom-knob`. A token is `--tk-` and its path with hyphens: `map.route.line` is `var(--tk-map-route-line)`.

## What a theme can't do

- Hide whether the vehicle is armed, or a caution or an error. A theme whose styles do is not applied.
- Have text, warnings or what is chosen in colors that can't be read on their ground: the contrast is checked in dark and in light
  (`LEGIBLE` in `core/src/theme/resolve.ts`).
- Load anything: no `@import`, no address. A picture is written into the file, `url("data:…")`. No scripts.

## In the code

| | |
|---|---|
| `packages/core/src/theme` | the format and its checks (`format.ts`), putting a theme together (`resolve.ts`), the schema (`schema.ts`) |
| `packages/ui/src/theme/tokens.ts` | a token in TypeScript: `token()`, `css()`, `amount()`, and `useTokens` to draw again with another theme |
| `packages/ui/src/theme/tokens.css` | the short names the styles use (`--cy`, `--p1`) |
| `packages/ui/src/theme/theme.ts` | applies one. The app's styles are in the layer `app`, a theme's over them in `theme` (`apps/desktop/scripts/build.ts`), and `guard.css` over both |
| `packages/ui/src/fly/hud/views.ts` | what the HUD's place can show |
| `apps/desktop/src/main/themes.ts` | reads and watches the folder |

- A new color or measure is a token: add it to `base/theme.json`, run `node tools/themes/schema.ts`, and use it by its name.
  `packages/ui/test/theme-names.test.ts` fails on a color written into the interface, and on code that asks which theme it is.
- A map layer names a token with `slot('map.route.line')`; `GeoLayer` puts the color in, and again when the theme changes.
- A new HUD is an entry in `hudViews`. One that isn't drawn on the HUD's canvas has its own `View`, which gets the vehicle's data and fills the space.
