import type { InputHTMLAttributes } from "react";

import { cn } from "../../lib/utils";

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
}

export default function Checkbox({ label, className = "", ...props }: CheckboxProps) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-center gap-space-3", className)}>
      <span className="relative inline-flex shrink-0">
        <input
          type="checkbox"
          className="focus-ring peer size-5 cursor-pointer appearance-none rounded-1 border border-ink-muted/75 bg-ground checked:border-2 checked:border-signal-ink checked:bg-signal-ink/10"
          {...props}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="pointer-events-none absolute inset-0 hidden size-5 text-signal-ink peer-checked:block"
        >
          <path
            d="M5 10.5l3.5 3.5L15 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
          />
        </svg>
      </span>
      <span className="text-sm text-ink">{label}</span>
    </label>
  );
}
