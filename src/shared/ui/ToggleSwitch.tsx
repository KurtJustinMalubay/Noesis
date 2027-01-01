import { forwardRef, type ReactNode } from "react";

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: ReactNode;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  "data-testid"?: string;
}

/**
 * Accessible flat switch control (36x20px track, 16px thumb, 120ms snap).
 * Replaces native browser checkboxes inside settings and preference rows.
 */
export const ToggleSwitch = forwardRef<HTMLButtonElement, ToggleSwitchProps>(
  function ToggleSwitch(
    {
      checked,
      onChange,
      label,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedBy,
      disabled = false,
      id,
      className = "",
      "data-testid": dataTestId,
    },
    ref
  ) {
    const switchButton = (
      <button
        ref={ref}
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        data-testid={dataTestId}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-[1px] transition-[background-color,border-color,opacity] duration-[120ms] ease-[var(--ease-snap)] after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${
          checked
            ? "border-transparent bg-[var(--color-accent-button)]"
            : "border-[var(--border-strong)] bg-[var(--surface-well)] hover:bg-[var(--color-hover)]"
        } ${!label ? className : ""}`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none block h-4 w-4 rounded-full transition-transform duration-[120ms] ease-[var(--ease-snap)] motion-reduce:transition-none ${
            checked
              ? "translate-x-4 bg-[var(--color-accent-foreground)]"
              : "translate-x-0 bg-[var(--ink-2)]"
          }`}
        />
      </button>
    );

    if (!label) return switchButton;

    return (
      <label
        className={`inline-flex cursor-pointer items-center gap-2.5 text-sm text-[var(--ink-1)] select-none ${
          disabled ? "cursor-not-allowed opacity-55" : ""
        } ${className}`}
      >
        {switchButton}
        <span>{label}</span>
      </label>
    );
  }
);
