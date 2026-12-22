# Theme specifications

Mockups: [direction-a.html](direction-a.html) (`blinds`), [direction-b.html](direction-b.html) (`paste`), [direction-c.html](direction-c.html) (`clack`), overview [index.html](index.html).
Append `?screen=ID&lang=en` to a mockup to see one screen full size. IDs: `home search draw4 draw2 draw3 rv4 rv3 rv2 saved gone desk`. Add `&still=1` to skip animation.

## 1. Choosing a theme

- Pick at random on every page load, in an inline script in `<head>` before first paint:
  `document.documentElement.dataset.theme=['blinds','paste','clack'][Math.random()*3|0]`
- Tokens live under `[data-theme="..."]`. Load only the chosen theme's fonts (`font-display: swap`).
- The theme never changes during a visit (rematch included) and is never sent to the server.
- DOM and interface strings are identical in all themes. A theme supplies tokens, decoration CSS and the small art listed in its notes.
- The picture (paper, strokes, PNG, link page) never depends on the theme. No theme may tint, crop, offset or rotate a piece once the reveal has ended.

## 2. Paper and ink (shared by all themes)

`--paper: #F7F8F8` (cool near-white). The eraser paints paper (`c: 0` in docs/plan.md).

| id `c` | Token | Hex | vi | en | Contrast on paper |
|---|---|---|---|---|---|
| 1 | `--ink-1` | `#000000` | Đen | Black | 19.7 |
| 2 | `--ink-2` | `#C4161C` | Đỏ | Red | 5.7 |
| 3 | `--ink-3` | `#E87400` | Cam | Orange | 2.9 |
| 4 | `--ink-4` | `#F5CE00` | Vàng | Yellow | 1.4 |
| 5 | `--ink-5` | `#009E73` | Xanh lá | Green | 3.2 |
| 6 | `--ink-6` | `#2142A8` | Xanh dương | Blue | 8.2 |
| 7 | `--ink-7` | `#F28CC0` | Hồng | Pink | 2.1 |
| 8 | `--ink-8` | `#4E2E10` | Nâu | Brown | 11.5 |

- Ids and colour meanings are the same as `shared/palette.js` today, so seed halves keep their sense. Only the hex values change, plus paper (`#FFFCF5` there now).
- Values were searched for the largest minimum OKLab distance under normal vision and simulated protanopia, deuteranopia and tritanopia (Machado matrices). Simulation only; not tried with colour-blind players. Red/green/brown remain the hardest family.
- Orange, yellow and pink are pale on paper. They are fill colours; outlines read best in black, blue, brown or red. WCAG contrast rules apply to the interface, not to what players draw.
- Never colour alone: the selected swatch has a tick and an outline, the colour name is printed under the palette, and every swatch has the name as its label.

## 3. Tokens (same names in every theme)

| Property | `blinds` | `paste` | `clack` |
|---|---|---|---|
| `--font-display` | `Fraunces,Georgia,serif` | `"Big Shoulders Display","Arial Narrow",sans-serif` | `"Baloo 2","Arial Rounded MT Bold",sans-serif` |
| `--font-body` | `Nunito,"Trebuchet MS",sans-serif` | `Overpass,"Trebuchet MS",sans-serif` | `Lexend,Verdana,sans-serif` |
| `--display-weight` | `700` | `900` | `800` |
| `--display-case` | `none` | `uppercase` | `none` |
| `--display-leading` | `1.3` | `1.28` | `1.3` |
| `--display-variation` | `"SOFT" 100` | `normal` | `normal` |
| `--size-brand` | `52px` | `72px` | `76px` |
| `--size-title` | `34px` | `40px` | `34px` |
| `--size-button` | `21px` | `27px` | `23px` |
| `--size-prompt` | `22px` | `28px` | `23px` |
| `--size-prompt-long` | `17px` | `20px` | `17px` |
| `--bg` | `#0F2730` | `#FFFFFF` | `#FFFFFF` |
| `--on-bg` | `#FFF0DC` | `#16181A` | `#0C3B2E` |
| `--scene` | `#4A2029` | `#7CCBF0` | `#FFB3CF` |
| `--on-scene` | `#FFF0DC` | `#16181A` | `#0C3B2E` |
| `--surface` | `#351620` | `#FFFFFF` | `#FFFFFF` |
| `--on-surface` | `#FFF0DC` | `#16181A` | `#0C3B2E` |
| `--dock` | `#CBD6D2` | `#16181A` | `#FFFFFF` |
| `--on-dock` | `#1E1216` | `#FFFFFF` | `#0C3B2E` |
| `--header` | `#351620` | `#FFD400` | `#FFB3CF` |
| `--on-header` | `#FFF0DC` | `#16181A` | `#0C3B2E` |
| `--timer-bg` | `#20101A` | `#16181A` | `#0C3B2E` |
| `--on-timer` | `#FFC65C` | `#FFFFFF` | `#FFFFFF` |
| `--tray` | `#CBD6D2` | `#16181A` | `#FFFFFF` |
| `--on-tray` | `#1E1216` | `#FFFFFF` | `#0C3B2E` |
| `--primary` | `#1E1216` | `#FFD400` | `#0C3B2E` |
| `--on-primary` | `#FFF0DC` | `#16181A` | `#FFFFFF` |
| `--secondary` | `#FFC65C` | `#FFFFFF` | `#FFFFFF` |
| `--on-secondary` | `#1E1216` | `#16181A` | `#0C3B2E` |
| `--selected` | `#1E1216` | `#FFD400` | `#0C3B2E` |
| `--on-selected` | `#FFF0DC` | `#16181A` | `#FFFFFF` |
| `--accent` | `#FFC65C` | `#D3260F` | `#0C3B2E` |
| `--on-accent` | `#1E1216` | `#FFFFFF` | `#FFFFFF` |
| `--frame` | `#20101A` | `#16181A` | `#0C3B2E` |
| `--focus` | `#9FE3CB` | `#16181A` | `#0C3B2E` |
| `--frame-width` | `8px` | `8px` | `6px` |
| `--radius` | `4px` | `0px` | `16px` |
| `--swatch-radius` | `50%` | `50%` | `12px` |
| `--btn-border` | `2px` | `2px` | `3px` |
| `--btn-line` | `var(--on-dock)` | `var(--frame)` | `var(--frame)` |
| `--btn-shadow` | `none` | `none` | `0 5px 0 #35B56F` |
| `--reveal-delay` | `.5s` | `.3s` | `.3s` |
| `--reveal-stagger` | `.28s` | `.45s` | `0s` |
| `--reveal-duration` | `1.1s` | `1s` | `1.15s` |
| `--reveal-ease` | `cubic-bezier(.6,0,.2,1)` | `cubic-bezier(.3,.1,.3,1)` | `cubic-bezier(.7,0,.3,1)` |

Pairs: `--scene/--on-scene` screen background and its text, `--surface/--on-surface` notes and checkboxes, `--dock/--on-dock` bottom action area, `--header/--on-header` drawing header, `--timer-bg/--on-timer`, `--tray/--on-tray` tool tray, `--primary`, `--secondary`, `--selected`, `--accent` (saved-half tag). `--bg/--on-bg` is the page behind a centred column (and the mockup review page). Every text pair measures 5.2:1 or better. Decoration colours written directly in a theme's CSS (brick, blinds, boards, tile colours) are not tokens.

## 4. Fonts

All confirmed to serve a `vietnamese` subset from `fonts.googleapis.com/css2` with a desktop Chrome User-Agent.

| Theme | Display | Body | Replaces |
|---|---|---|---|
| `blinds` | Fraunces 700, `SOFT` 100 (soft edges, like lettering behind glass) | Nunito 500/700 | Averia Serif/Sans Libre |
| `paste` | Big Shoulders Display 900, capitals | Overpass 500/700 | unchanged |
| `clack` | Baloo 2 800 (fat and round) | Lexend 500/700 | Bagel Fat One |

## 5. Layout by room size

| Players | Whole picture | Piece (plan.md units) | Piece ratio | My-piece label (vi / en) |
|---|---|---|---|---|
| 2 | 4:3 | 1440 x 2160, left and right | 2:3 | nửa trái, nửa phải / left half, right half |
| 3 | 3:4 | 2160 x 960, top, middle, bottom | 9:4 | dải trên, dải giữa, dải dưới / top, middle, bottom strip |
| 4 | 1:1 | 1200 x 1200, 2 x 2 | 1:1 | trên trái, trên phải, dưới trái, dưới phải / top left... |

- Drawing canvas: a flexible box with `container-type: size`; canvas `width: min(100cqw, 100cqh * ratio)` with `aspect-ratio`. It shrinks to fit and never scrolls.
- Dashed lines on the canvas mark the edges that meet other pieces (the mockups show the first seat; other seats mirror it).
- The mini map has the same arrangement as the picture, a tick on your piece and the position in words.

## 6. Reveal

Delay, stagger, duration and easing are the `--reveal-*` tokens. `--i` is the piece's order, `--n` the piece count. Times are seconds from the reveal message. Buttons work during the animation.

| Theme | 2 pieces | 3 pieces | 4 pieces |
|---|---|---|---|
| `blinds` | Blinds lift left, then right. Up by 1.9, one vertical bar fades by 2.7. | Storeys lift top to bottom. Up by 2.2, two horizontal bars fade by 3.0. | Order top left, bottom left, top right, bottom right. Up by 2.4, cross bars fade by 3.3. |
| `paste` | Roller goes down the left sheet, then the right. Done 1.75. | Roller goes left to right across each strip, top strip first. Done 2.2. | Roller goes down each sheet in reading order. Done 2.65. |
| `clack` | Halves start 40 px apart sideways, tilted, and clack together. | Top comes from above, bottom from below, middle from the right. | Each corner comes in diagonally. |

- `blinds`: each cover dips 3% and lifts by -102%. Bars are drawn over the picture and end at opacity 0.
- `paste`: the sheet is uncovered with `clip-path`, lands slightly crooked (3 px, under 1 degree) and straightens in the last 20%.
- `clack`: all pieces move together; hit about 1.25, settled 1.45; seat-coloured rings gone by 1.75; frame closes about 1.4; all eyes open 1.6 to 1.85. Eyes sit outside the picture: above and below (2: above only; 3: left of each strip).
- A removed piece does not animate. It is there as a blank from the start.
- Replays do not happen on reconnect or language change.

**Reduced motion** (`prefers-reduced-motion: reduce`), all themes and sizes: all animation and transition off. The joined picture is shown at once: blinds up and no bars, sheets straight and no roller, tiles together with eyes open and no rings. Saved-half tag, removed blank and text are unchanged.

## 7. Components

Common:
- **Screen**: a column that scrolls if it must. Nothing is fixed or floating over controls. Bottom actions sit in the dock, in normal flow. On desktop, a centred column up to 520 px on `--scene`; drawing uses three columns (header, canvas, tools).
- **Language switch** (home, top right): two buttons, `VI` and `EN`, at least 44 px, `aria-pressed`; selected is filled and ticked. Sets `<html lang>`, is remembered locally, defaults from the browser language. It changes text only.
- **Palette**: radio group, 8 across, 44 px targets. **Tool row**: brush sizes, eraser, undo, clear; icon plus word. The mockups show three sizes; `shared/palette.js` has four (14, 28, 52, 96), so the app needs a fourth button (tool row 7 across, or 4 + 3).
- **Reveal actions**: Rematch and Next, then Download, Share, Report, then "Remove my piece" (dashed, underlined, lowest emphasis).
- **Remove my piece**: ask once more before doing it ("Gỡ hẳn mảnh của bạn? Không hoàn tác được." / "Remove your piece for good? This cannot be undone."), focus on Cancel. Then the piece becomes the blank everywhere (reveal, link page, PNG) and the button disappears. If the half was saved, it also becomes blank in every picture paired with it. When every piece is removed, show "Mọi mảnh của tranh này đã được gỡ / Every piece of this picture was removed" and hide Download and Share (not drawn). The blank is paper with a dashed outline, a bin icon, "Mảnh đã gỡ / Piece removed" and "Người vẽ đã gỡ mảnh này. / The artist took it down.". In a 3-player strip the icon and text sit in one row. The mockup confirmation dialog is not drawn.
- **Let my half be reused**: a checkbox, unchecked by default, 2-piece rounds only (as plan.md), per picture. Offered only if the half qualifies. The whole card is the target. Unticking withdraws it, which stops further use only; say so, and point to "Remove my piece" for erasing (plan.md).
- **Saved half**: "Nửa đã lưu / Saved half" tag plus a sentence. Also say it on the search and drawing screens (plan.md; the drawing-screen label is not drawn). No Rematch.

Per theme:
- `blinds`: brick `--scene` (two 2 px line gradients), night-blue home sky with a stone sill, window-pane hero and search seats (lit = someone there, with name and tick; dark dashed = waiting), dark window frame with a lamp-amber ring around the canvas and picture. Circles for swatches, 4 px corners.
- `paste`: sky-blue scene, billboard hero with one bare sheet, numbered crew list on hi-vis yellow (hatched = waiting), hazard stripe under the drawing header, square corners.
- `clack`: pink scene, four tile characters with distinct head shapes (not colour only), dashed "?" tile while waiting, 16 px corners, buttons with a hard bottom edge that press down, rounded tray top. Screen tints: search mint `#BFF0D4`, reveal pale blue `#BFE3FF`.

## 8. Long text

- Buttons: `min-height`, never fixed height; text centred and allowed to wrap; `--display-leading` at least 1.28 for big buttons.
- Display text: `text-wrap: balance; overflow-wrap: break-word`; never `nowrap`, never `overflow: hidden` on a text box.
- Line height for display text is 1.28 or more so capitals with stacked marks (Ế, Ỗ, Ự) are not clipped. Do not tighten it.
- Prompts: `--size-prompt`; add class `long` (uses `--size-prompt-long`) when the prompt is over 36 characters. Tested up to about 90. Cap prompts at 90 characters in the data.
- Action buttons drop to one per row when a column would be under 150 px.

## 9. Short and narrow screens

The mockups use container queries on the screen box; in the app, `100dvh` on the root gives the same result.
- Height 720 px or less: smaller title and hero, tighter dock, smaller timer, drawing hint hidden.
- Height 820 px or less: smaller reveal picture so the actions come sooner.
- Width 383 px or less: palette 4 x 2, tools 3 x 2, the mini map grid is hidden and only the position in words stays.
- At 390 x 664, home, search and drawing fit; some reveal screens scroll (always in `clack`, 2 pieces and saved half in all). At 320 x 568, home, search and reveal may scroll; drawing fits.
