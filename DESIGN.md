---
name: fft-lab
description: An FFT written from scratch, proven live in the browser.
colors:
  forest-ground: "#0d1a13"
  forest-panel: "#12221a"
  forest-raised: "#172b21"
  forest-hover: "#1d3428"
  border: "#24392d"
  border-strong: "#335040"
  grid: "#1c3026"
  axis: "#4a6656"
  text: "#e6efe9"
  muted: "#9db3a5"
  canvas-axis-text: "#c4d4c9"
  leaf-accent: "#5ad38f"
  leaf-accent-hover: "#74e0a3"
  on-accent: "#0b1510"
  series-1-blue: "#338ced"
  series-2-orange: "#e76624"
  series-3-teal: "#00a888"
  series-4-amber: "#d28e05"
  series-5-pink: "#e24d8b"
  series-6-green: "#0aac23"
typography:
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.1rem"
    fontWeight: 650
    letterSpacing: "-0.01em"
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label-strong:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.93rem"
    fontWeight: 600
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.87rem"
    fontWeight: 400
  mono:
    fontFamily: "ui-monospace, 'SF Mono', 'Cascadia Mono', Consolas, monospace"
    fontSize: "0.82rem"
    fontWeight: 400
rounded:
  swatch: "2px"
  segment: "6px"
  control: "7px"
  surface: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.leaf-accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "4px 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.leaf-accent-hover}"
  button-secondary:
    backgroundColor: "{colors.forest-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "4px 12px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.forest-hover}"
  select:
    backgroundColor: "{colors.forest-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "4px 32px 4px 12px"
    height: "36px"
  tab-track:
    backgroundColor: "{colors.forest-ground}"
    rounded: "{rounded.surface}"
    padding: "3px"
  tab:
    textColor: "{colors.muted}"
    typography: "{typography.label-strong}"
    rounded: "{rounded.segment}"
    padding: "0 14px"
    height: "32px"
  tab-current:
    backgroundColor: "{colors.forest-raised}"
    textColor: "{colors.text}"
  panel:
    backgroundColor: "{colors.forest-panel}"
    rounded: "{rounded.surface}"
    padding: "16px"
  route-chip:
    backgroundColor: "{colors.forest-raised}"
    textColor: "{colors.text}"
    typography: "{typography.mono}"
    rounded: "{rounded.segment}"
    padding: "4px 10px"
  chart-tooltip:
    backgroundColor: "{colors.forest-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.segment}"
    padding: "6px 8px"
---

# Design System: fft-lab

## Overview

**Creative North Star: "The Forest-Floor Workbench"**

fft-lab is the category-standard dark developer-tool shell, done carefully: a compact top bar, a segmented tab control, a 300px control rail and one large plot pane. Its color comes from the ground up. Every neutral is tinted toward forest green, so the whole shell reads green at a glance without any neon accent doing the work. A single leaf green marks only the primary action, focus, selection and links.

The chrome recedes so the data can lead. Craft is carried by 1px borders, a tight spacing rhythm, tabular numerals and a disciplined type ramp, not by decoration. Surfaces are flat fills: no gradients, no glow, no glass. The only saturated color on screen beyond the accent belongs to data: the chart series and the spectrogram colormap.

**Key Characteristics:**
- Green-tinted neutral ladder (ground, panel, raised, hover) separated by 1px borders.
- One leaf-green accent, reserved for primary action, focus, selection and links.
- System UI type with a mono for planner and clock data; no web fonts.
- Flat fills, 6 to 8px radii, inset-ring selection instead of shadows.
- Data colors (series palette, colormaps) are separate from chrome colors.

## Colors

A low-chroma forest-green neutral ladder with one leaf-green accent, plus a validated six-color data palette that lives only inside charts.

### Primary
- **Leaf Green** (leaf-accent): the Play button fill, focus outlines, text caret, selection tint, links, native control accent-color, and the highlighted butterfly stage in the Explainer. The Play label in on-accent sits on it at 9.9:1.
- **Bright Leaf** (leaf-accent-hover): hover fill of the primary button only.
- **Night Moss Ink** (on-accent): text and icons on the accent fill.

### Neutral
- **Forest Ground** (forest-ground): page background and the tab track well.
- **Forest Panel** (forest-panel): top bar, panels, the plot view, the pinned mobile transport bar, and the spectrogram canvas background.
- **Raised Moss** (forest-raised): controls, the current tab segment, route chip, tooltips.
- **Hover Moss** (forest-hover): hover fill of secondary buttons and selects.
- **Border** (border): the default 1px hairline around panels, bars, chips and table rows.
- **Strong Border** (border-strong): control outlines, the current tab's inset ring, inactive butterfly wires.
- **Grid** (grid) and **Axis** (axis): chart gridlines and axes; axis also serves as the hover border of controls.
- **Pale Leaf Text** (text): body copy and values; 15.2:1 on forest-ground.
- **Sage Muted** (muted): labels, hints, captions, inactive tabs; 6.7 to 8.0:1 across the surfaces.
- **Canvas Axis Text** (canvas-axis-text): spectrogram axis labels painted on canvas only.

### Data
- **Series palette** (series-1-blue through series-6-green): chart lines in this fixed order. series-1 is always fftlab.
- **Spectrogram colormaps** (viridis, magma, inferno, grayscale): user-selected data encodings, not chrome tokens.

### Named Rules
**The Ground-Up Green Rule.** Green identity comes from the tinted neutrals, not from spending the accent. The accent appears only on the primary action, focus, selection, links and the active state of a diagram.

**The Fixed Series Order Rule.** The series palette passed the dataviz validator on forest-panel in exactly this order. Moving fftlab onto the green slot failed color-vision-deficiency separation (deutan ΔE 0.4), so the order is locked; add series at the end, re-validated.

**The Data Is Not Chrome Rule.** Series colors and colormaps never style controls, borders or text outside a chart; chrome colors never encode data.

**The Canvas Mirror Rule.** Canvas paint cannot read CSS custom properties, so canvas constants copy the token values (background is forest-panel, frame lines are text at 30% alpha). Change a token and its canvas mirror together.

## Typography

**Body Font:** system-ui (with -apple-system, Segoe UI, Roboto, sans-serif)
**Label/Mono Font:** ui-monospace (with SF Mono, Cascadia Mono, Consolas, monospace)

**Character:** The platform's own UI face, so the site feels like a native tool and costs nothing to load. Mono is reserved for machine output: the radix route chip, the playback clock, butterfly indices and twiddle formulas.

### Hierarchy
- **Headline** (700, 1.2rem, 1.3): the fft-lab wordmark in the top bar.
- **Title** (650, 1.1rem): section headings on the Benchmark and Explainer tabs.
- **Label strong** (600, 0.93rem): tabs, panel summaries, buttons, the Source label.
- **Body** (400, 15px, 1.5): running text; hints cap at 75ch.
- **Label** (400, 0.87rem): field labels, hints, captions, readouts, legend items, the tagline.
- **Mono** (400, 0.82rem): the route chip; the clock uses mono at 0.87rem.

### Named Rules
**The Tabular Numbers Rule.** Every changing number (outputs, readouts, clock, tables, chart ticks, tooltips) uses tabular numerals so values do not jitter.

**The System Stack Rule.** System fonts only. No web fonts are loaded.

## Layout

A top bar over a two-column app grid at wide widths: a 300px rail (Source panel above collapsible Analysis and Display panels) beside a flexible view pane, gapped 16px vertically and 20px horizontally, with 20px 24px 32px page padding. The plot height is clamped so the whole spectrogram view fits a 900px-tall window. Benchmark and Explainer use a single column of panels at 16px gaps; benchmark charts tile at a 420px minimum, and the Explainer pairs the butterfly diagram with its detail column (1.6fr to 1fr).

Below 900px the grid stacks to source, view, controls; padding tightens to 16px 12px 24px; the top bar's nav takes a full row; charts drop to 240px tall; and the transport row pins to the bottom of the viewport on the forest-panel fill with a top hairline, honoring the safe-area inset. Spacing steps are 4, 8, 12, 16, 20, 24 and 32px. Interactive targets are at least 24px, and stacked checkboxes keep 24px spacing.

## Elevation & Depth

The system is flat. Depth comes from tonal layering (ground, panel, raised, hover) and 1px borders, never from drop shadows. The one shadow in the build is an inset 1px ring in border-strong that marks the current tab segment.

### Named Rules
**The Hairline Depth Rule.** A surface steps one tone up from its parent and takes a 1px border; nothing floats on a shadow, glow or blur.

## Shapes

Gently rounded and consistent: 8px for surfaces (panels, plot view, tab track, drop overlay), 7px for controls (buttons, selects, number inputs), 6px for small inset pieces (tab segments, route chip, tooltips), 2px for legend swatches. Icons are drawn inline SVG at 14px, filled or stroked at 1.75 with round joins. The disclosure chevron and the select arrow are the same drawn 12px chevron in muted.

## Components

### Buttons
- **Shape:** gently rounded (7px), 36px minimum height, label strong weight, 8px gap for an icon.
- **Primary:** leaf-accent fill and border with on-accent text, 4px 16px padding. One per view: Play.
- **Secondary:** forest-raised fill, border-strong outline, text color, 4px 12px padding.
- **Hover / Focus:** secondary moves to forest-hover with an axis border; primary to leaf-accent-hover. Fills and borders ease over 160ms on the shared ease-out curve. Focus is a 2px leaf-accent outline at 2px offset.
- **Disabled:** 45% opacity, default cursor.

### Segmented Tabs
- **Style:** a forest-ground track with a 1px border, 3px padding and 8px radius holding 32px segments.
- **States:** inactive segments are muted; hover and current move to forest-raised with text color, and the current segment adds an inset 1px border-strong ring.

### Panels
- **Corner Style:** 8px.
- **Background:** forest-panel with a 1px border.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Internal Padding:** 16px (the plot view uses 14px 16px 16px).
- Collapsible panels use a native disclosure with the drawn chevron rotating from right to down.

### Inputs / Fields
- **Style:** selects and number inputs share the secondary button fill, outline and 7px radius at 36px tall; selects carry the drawn chevron at right 10px.
- **Native controls:** radios, checkboxes, ranges and progress take accent-color leaf-accent.

### Route Chip
The planner's radix route (for example N=2048 real, via N=1024) in mono on forest-raised with a 1px border and 6px radius. It hides when empty.

### Charts
SVG line charts with grid lines, axis lines, muted 12px tick labels, direct end labels in text color, dots ringed in forest-panel, a dashed muted crosshair and a forest-raised tooltip. Legend items are toggle buttons with a 2px-radius swatch; a hidden series drops to 45% opacity with a strikethrough.

### Records
The sample picker: one 44px disc per clip, its spectrogram bent so time runs clockwise from the top. A native radio group; the chosen disc has a 2px leaf-accent ring. While a clip plays, its disc turns once per clip, so the moment being heard is at the top. The visitor's own file is a plain disc with one mark.

## Motion

Motion shows something true about the audio, the algorithm or a result; otherwise it is left out. The rules live in `web/src/motion/motion.ts`.

- **Setting.** Every effect obeys the header's Motion control: On, Reduced or Off, defaulting to the system. Below On, changes are instant.
- **Benchmarks.** While one runs, no animation, loop or playback is allowed.
- **Data.** Reveals only uncover: the finished spectrogram or chart is already in place, and nothing plotted moves from its position. Live effects read their levels from the clip through this project's FFT.
- **Input.** Never clip, transform or cover the page in a way that takes clicks from it. Animated text keeps its real text in the DOM.
- **Timing.** 160ms for state changes, 200 to 420ms for transitions, up to 700ms for a one-off reveal (the title's swap is 1.3s). Ease-out by default; overshoot is for sizes only.

## Do's and Don'ts

### Do:
- **Do** keep leaf-accent to the primary action, focus, selection, links and an active diagram state.
- **Do** layer surfaces by tone (forest-ground, forest-panel, forest-raised, forest-hover) with 1px borders.
- **Do** use the series palette in its validated order, with fftlab first.
- **Do** set tabular numerals on every number that changes.
- **Do** update a spectrogram canvas constant whenever the CSS token it mirrors changes.
- **Do** keep targets at 24px or more and respect the Motion setting (see Motion).

### Don't:
- **Don't** use gradients, glow, glass or drop shadows on chrome. Two moving marks are exempt: the light that crosses Play once when a clip is ready, and the short fade behind the playhead.
- **Don't** load web fonts; use the system stack and the mono stack.
- **Don't** use series colors or colormaps to style chrome, or chrome tokens to encode data.
- **Don't** reorder the series palette or put fftlab on the green slot.
