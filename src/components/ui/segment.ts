const SEGMENT_BASE =
  "focus-ring press min-h-11 border px-3 text-sm touch-manipulation first:rounded-l-1 last:rounded-r-1 not-first:-ml-px";

export function segmentClass(selected: boolean): string {
  return `${SEGMENT_BASE} ${
    selected
      ? "relative border-signal-ink bg-signal-tint font-semibold text-signal-ink"
      : "border-control-line text-ink-muted hover:text-ink"
  }`;
}
