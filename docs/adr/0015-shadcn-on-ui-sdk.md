# Components are shadcn/ui on its UI SDK base

Scott asked on 2026-12-06 to use shadcn/ui's new UI SDK base in scottmacleod.co, rollin and planning-poker.

## What changed

- `components.json` sets the project up as a shadcn project on the `ui-sdk-nova` style, so new components come from shadcn's ui-sdk base.
- `Button`, `Input` and the segmented `Toggle` look (`segmentClass`) now declare their variants with `class-variance-authority`, as shadcn components do. `src/lib/utils.ts` exports `cn`. The classes are unchanged, so the built CSS is byte-identical and nothing looks different.

## What stays the product's own

- `cn` is `cva`'s `cx`, without `tailwind-merge`. tailwind-merge is about 8 kB gzipped and the JS budget allows 5 kB of growth over main; the components never pass conflicting classes, so merging isn't needed.
- shadcn's semantic tokens (`--primary`, `--border` …) aren't defined: `index.css` may only add `--poker-*` tokens (its tests say so), so components use the `--sm-*` utilities (`bg-signal`, `border-control-line`).
- `cva`'s variant objects stay private to each file, because `react/only-export-components` forbids exporting them beside a component.

## Cost

`class-variance-authority` 0.7.1 is the only new dependency. The main JS bundle grew 0.4 kB gzipped (92.76 to 93.26 kB on `bun run build`); CSS is unchanged at 7.00 kB.
