# Design assets

| Path | Contents |
|---|---|
| `tokens.json` | Both palettes with the role of each colour, HUD colours, type scale, radii, sizes, plot-line order |
| `tokens.css` | The same colours as CSS variables: `:root` is dark, `[data-theme="light"]` is light |
| `icons/` | 63 SVG icons, 24 × 24, stroked in `currentColor`. `td-mark.svg`, `sat.svg` and `joy.svg` are filled shapes. |
| `fonts/` | Open Sans variable font (weights 300 to 800) and its licence, the SIL Open Font License 1.1 |
| `mocks/INDEX.md` | The 88 boards by row, with what each shows |
| `mocks/html/` | Every board as one standalone HTML file, dark (`Name.html`) and light (`Name-Light.html`). Open in a browser; no network needed. |
| `mocks/html/img/` | Map imagery used by the mocks |
| `mocks/png/dark/`, `mocks/png/light/` | A 1440 × 900 screenshot of each board (other sizes for the `Size*` boards), as JPEG |

## Reading a mock

- Each HTML file carries its whole stylesheet in one `<style>` block: the token values at the top, then the component classes (`.btn`, `.fld`, `.chip`, `.seg`, `.tabs`, `.row`, `.card`, `.menu`, `.win` and so on). These are the reference implementation of `docs/05-ui-design-system.md`.
- Layout inside a board uses inline styles. Read them for exact sizes and gaps.
- The HUD, the maps and the diagrams are inline SVG. The HUD's geometry is described in `docs/06-screens.md`; the SVG shows the result at one size.
- The markup is not production markup. It was generated to draw a picture. Rebuild it as React components; do not copy it.
- Buttons and fields carry `aria-label` where the picture alone does not say what they are.

## What is sample data

Vehicle names (Tornado, Proton, Avenger), ports, parameter values, the mission near Jacobs Well, messages, log names, tool counts and every number on every board. Where a mock's content differs from Titan Planner's, Titan Planner's is right.

## Map imagery

The aerial imagery in `mocks/html/img/` is from the Queensland Government's open imagery service ("Imagery © State of Queensland"), fetched for these drawings. Its licence terms were not reviewed. It is here so the mocks look like the product; it is not a recommendation to ship that service as a map provider. See decision D-05.

## Marks that belong to others

- The Titan Dynamics mark in `icons/td-mark.svg` was redrawn from Titan Planner's `Resources/TD_MP.png`. Replace it with the official vector (decision D-13).
- `icons/sat.svg` was traced from Titan Planner's `Resources/gps.png`; `icons/joy.svg` was rebuilt from the outline in `Controls/ToolStripJoystickButton.cs`.
- The Long Range Hooligans logo appears on the `WinLrh` board as Titan Planner ships it.
