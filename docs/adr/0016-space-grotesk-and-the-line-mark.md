# Space Grotesk and the line mark

Scott chose a new identity for all three sm_ products on 2026-12-07: lower-case letters in Space Grotesk 700 with a coloured line running out of the foot of the last stroke. scottmacleod.co is `sm`, rollin is `r` and planning poker is `p`. Poker's line is its existing Operations amber, so the icon matches the app; the `p`'s line runs out of the foot of its descender.

Space Grotesk replaces Hanken Grotesk for headings and text. JetBrains Mono stays for room ids and numbers. Space Grotesk stops at weight 700, so the extra bold steps (800) become bold (700) in `tokens.json`, `sm-core.css` and `sm-tailwind.css`. The wordmark is still text: `.sm-cursor` now overlaps the last letter so the line runs into it, and `.sm-cursor-r` reaches back to the r's stem.

The icons in `vendor/base/logos` come from `gen.py` in the project files (`logo/restart/rollout/`). Supersedes the type part of ADR-0014.
