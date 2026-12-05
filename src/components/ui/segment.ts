import { cva } from "class-variance-authority";

export const toggleVariants = cva(
  "focus-ring press min-h-11 border px-3 text-sm touch-manipulation first:rounded-l-1 last:rounded-r-1 not-first:-ml-px",
  {
    variants: {
      selected: {
        true: "relative border-signal-ink bg-signal-tint font-semibold text-signal-ink",
        false: "border-control-line text-ink-muted hover:text-ink",
      },
    },
    defaultVariants: { selected: false },
  },
);

export function segmentClass(selected: boolean): string {
  return toggleVariants({ selected });
}
