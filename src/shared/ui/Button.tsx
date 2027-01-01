import { forwardRef, type ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  tactile?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)] border border-[color-mix(in_srgb,var(--color-accent-button)_84%,#000_16%)] [box-shadow:inset_0_1px_0_rgba(255,255,255,0.14)] hover:brightness-[1.06] active:brightness-[0.96] active:scale-[0.985]",
  secondary:
    "bg-[var(--surface-raised)] text-[var(--ink-1)] border border-[var(--border-strong)] [box-shadow:inset_0_1px_0_rgba(255,255,255,0.04)] hover:bg-[var(--color-hover)] active:bg-[var(--surface-well)] active:scale-[0.985]",
  ghost:
    "bg-transparent text-[var(--ink-2)] border border-transparent hover:bg-[var(--color-hover)] hover:text-[var(--ink-1)] active:scale-[0.985]",
  danger:
    "bg-[var(--color-danger-soft)] text-[var(--color-danger)] border border-[var(--color-danger-border)] hover:bg-[var(--color-danger-soft)] hover:brightness-95 active:scale-[0.985]",
};

const TACTILE_VARIANT_CLASSES: Partial<Record<ButtonVariant, string>> = {
  primary: "btn-tactile btn-tactile-primary",
  secondary: "btn-tactile btn-tactile-secondary",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-11 shell:min-h-8 h-auto shell:h-8 px-2.5 text-[13px] font-medium",
  md: "min-h-11 shell:min-h-9 h-auto shell:h-9 px-3.5 text-[13px] font-medium",
  lg: "min-h-11 shell:min-h-10 h-auto shell:h-10 px-4 text-sm font-medium",
  icon: "min-h-11 min-w-11 h-11 w-11 shell:min-h-8 shell:min-w-8 shell:h-8 shell:w-8 p-0",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    tactile = variant === "primary" || variant === "secondary",
    type = "button",
    className = "",
    ...props
  },
  ref
) {
  const variantClass =
    tactile && TACTILE_VARIANT_CLASSES[variant]
      ? TACTILE_VARIANT_CLASSES[variant]
      : VARIANT_CLASSES[variant];

  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] transition-[background-color,border-color,color,box-shadow,transform,opacity,filter] duration-[var(--motion-duration-fast)] ease-[var(--ease-snap)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 motion-reduce:transform-none motion-reduce:transition-none ${SIZE_CLASSES[size]} ${variantClass} ${className}`}
      {...props}
    />
  );
});
