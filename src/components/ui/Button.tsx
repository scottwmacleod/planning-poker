import { Button as UiButton } from "@ui-sdk/react/button";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "focus-ring rounded-1 border font-sans font-semibold touch-manipulation transition-colors disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        signal:
          "press min-h-11 border-signal-ink bg-signal font-semibold text-on-signal enabled:hover:bg-signal-hover disabled:border-control-line disabled:bg-transparent disabled:text-ink-muted",
        outline:
          "border-control-line text-ink enabled:hover:border-ink enabled:hover:bg-surface-hover disabled:text-ink-muted",
      },
      size: {
        sm: "px-3 py-1 text-sm",
        md: "px-6 py-3 text-base",
        lg: "px-space-4 py-space-4 text-lg",
      },
    },
    defaultVariants: { variant: "outline", size: "sm" },
  },
);

type ButtonProps = ComponentProps<typeof UiButton> & VariantProps<typeof buttonVariants>;

export default function Button({
  variant,
  size,
  type = "button",
  className = "",
  ...props
}: ButtonProps) {
  const own = buttonVariants({ variant, size });
  return (
    <UiButton
      type={type}
      className={
        typeof className === "function" ? (state) => cn(own, className(state)) : cn(own, className)
      }
      {...props}
    />
  );
}
