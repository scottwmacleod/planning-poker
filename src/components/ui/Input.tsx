import { Input as UiInput } from "@ui-sdk/react/input";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "../../lib/utils";

const inputVariants = cva(
  "focus-ring rounded-1 border border-ink-muted/75 bg-ground text-ink placeholder:text-ink-muted",
  {
    variants: {
      size: {
        sm: "px-space-2 py-space-1 text-base sm:text-sm",
        md: "w-full px-space-4 py-space-3 text-base",
      },
    },
    defaultVariants: { size: "md" },
  },
);

type InputProps = Omit<ComponentProps<typeof UiInput>, "size" | "className"> &
  VariantProps<typeof inputVariants> & { className?: string };

export default function Input({ size, type = "text", className = "", ...props }: InputProps) {
  return <UiInput type={type} className={cn(inputVariants({ size }), className)} {...props} />;
}
