---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: []
---

# fft-lab web app (all three tabs)

Scope: web/index.html with the Spectrogram (front door), Benchmark and Explainer tabs. Visitor mode: Operate.
Audience and job: DSP and hardware recruiters or engineers judge rigor in a minute or two; the spectrogram demo is the proof.
Constraints: Lighthouse 100 in every category, keyboard access, 24px targets, system font stack only; numbers come only from recorded runs; ask before changing factual copy.
Craft bar: Linear and Vercel/Geist.

## Direction contract

THESIS: The category standard, done well: a dark developer-tool app shell whose green comes from the ground up, not from a neon accent. It refuses the glowing near-black and neon look and every decorative device; precision of borders, spacing and type carries the craft.

OWN-WORLD: Neutrals tinted toward forest green (ground #0d1a13, surfaces #12221a and #172b21, 1px borders #24392d), tinted enough to read as green at a glance. One leaf-green accent (#5ad38f) used only for the primary action, focus, selection and links. A system UI stack and a mono for planner data. Radii of 6 to 8px. Flat fills with no gradients, glow or glass.

STORY: Visitors see their audio turned into a spectrogram by the author's own FFT, read the radix route that produced it, then open Benchmark for measured numbers with caveats and Explainer for how the butterflies work.

FIRST VIEWPORT: A compact top bar (64px at 1440 wide: wordmark over a one-line tagline) on the left, tabs as a segmented control with the current tab as a raised neutral segment, and GitHub on the right. Below it, a 300px left sidebar of grouped controls (Audio, Analysis, Display) beside the main pane. The pane holds the route line as a mono chip, the spectrogram in a bordered surface filling the remaining height, and a transport row with Play as the green primary button.

FORM: canon (the category standard, chosen by the user over the roll), seed:cf44cfece204b923

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
