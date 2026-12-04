# The Rules sheet look

Type and colour superseded by ADR-0014 on 2026-12-04.

Recorded on 2026-12-01. Scott chose one shared design system for the three sm_ products, called Rules sheet. rollin's ADR-0026 has the same record.

**Shared core.** Fonts, neutrals, type scale, spacing, corners, motion, focus, buttons, inputs and status colours are the same in rollin, planning-poker and scottmacleod.co. Each product keeps its own accent (planning-poker is violet), its layout and one signature element.

**Type.** Bricolage Grotesque for headings and the wordmark, Figtree for everything people read, and Spline Sans Mono only for data: card values, the room id and vote results. This replaces Geist and Geist Mono.

**Ground.** A flat sage table with no dot grid. Buttons are 6px rounded rectangles, not pills.

**Game pieces.** Vote cards are drawn as pieces: a 1.5px ink outline and a 12px corner (`.sm-piece` in `vendor/base/sm-core.css`). `sm-core.css` loads in the `components` layer so Tailwind classes for the picked card still win.
