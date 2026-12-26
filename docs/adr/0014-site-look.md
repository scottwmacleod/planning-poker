# The site's look

Superseded in part by [ADR-0016](0016-space-grotesk-and-the-line-mark.md) (type) and [ADR-0017](0017-the-site-look-and-one-vermilion-accent.md) (colour).

Recorded on 2026-12-04. Scott chose to match planning-poker to the new scottmacleod.co ("M2, release notes, colour by status"), because the site now shows poker as a live demo and the two looked like different products. This replaces the type and colour parts of ADR-0013.

**Type.** Hanken Grotesk for headings, the wordmark and everything people read; JetBrains Mono for data (card values, the room id, vote results). Weights 400, 600 and 800 only. The font files are the site's own copies in `src/fonts/`, under the SIL Open Font Licence, so no font package is needed. Each font is split into a small file for the characters the app uses and an extended file for the rest. The small one also claims the invisible control characters, because WebKitGTK, Safari's engine on Linux, counts a line break in the page as text and fetched the 22 kB extended file for it on every first visit (2026-12-26). A carriage return stays with the extended file, the only one that holds it.

**Colour.** White page with near-black ink (#0A0A0A), or the reverse in dark mode, with plain grey neutrals instead of sage. The accent is the site's Operations amber (#A84E09 light, #F2A05B dark), the colour the site already gives planning-poker. Thinking marks and the flip question use neutral grey, so amber means one thing: voted, or the main action.

**Kept from ADR-0013.** Vote cards stay game pieces with a 1.5px ink outline and a 12px corner, buttons stay 6px rounded rectangles, and there are still no shadows.

**Not changed.** The favicon and app icons keep the p_ mark as it was.
