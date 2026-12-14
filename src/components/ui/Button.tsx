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
        primary:
          "press min-h-11 border-ink bg-ink font-semibold text-ground enabled:hover:bg-ink/85 disabled:border-ink-muted/75 disabled:bg-transparent disabled:text-ink-muted",
        outline:
          "press border-ink-muted/75 text-ink enabled:hover:border-ink enabled:hover:bg-ink/5 disabled:text-ink-muted",
      },
      size: {
        sm: "px-space-3 py-space-1 text-sm",
        md: "px-space-5 py-space-3 text-base",
        lg: "px-space-4 py-space-4 text-base",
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
