import { cva } from "class-variance-authority";

export const toggleVariants = cva(
  "focus-ring press border px-space-3 text-sm touch-manipulation first:rounded-l-1 last:rounded-r-1 not-first:-ml-px",
  {
    variants: {
      selected: {
        true: "relative border-signal-ink bg-signal-ink/10 font-semibold text-signal-ink",
        false: "border-ink-muted/75 text-ink-muted hover:text-ink",
      },
      size: {
        md: "min-h-11",
        sm: "py-space-1 max-sm:min-h-11",
      },
    },
    defaultVariants: { selected: false, size: "md" },
  },
);

export function segmentClass(selected: boolean, size: "md" | "sm" = "md"): string {
  return toggleVariants({ selected, size });
}
