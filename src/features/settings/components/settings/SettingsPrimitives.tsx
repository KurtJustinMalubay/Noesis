import type { ReactNode } from "react";

export const settingsSelectClass =
  "mt-1 w-full select-text rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-2.5 text-xs text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-soft)]";

export const settingsDropdownClass = `${settingsSelectClass} settings-dropdown appearance-none pr-10`;

export function SettingsField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-xs font-medium text-[var(--color-ink)]">{label}</legend>
      <div className="mt-1">{children}</div>
    </fieldset>
  );
}

export function SegmentedSetting({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex gap-0 overflow-hidden rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-0">
      {options.map(([option, label]) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`min-h-10 flex-1 rounded-none px-3 py-2 text-xs font-medium transition ${
            value === option
              ? "bg-[var(--color-selected)] font-semibold text-[var(--color-accent)] shadow-[inset_4px_4px_0_0_transparent]"
              : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function StatCard({
  label,
  value,
}: {
  label: string;
  value: number | string | undefined;
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3">
      <p className="font-mono text-[11px] text-[var(--color-muted)]">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-[var(--color-ink)]">
        {value ?? "—"}
      </p>
    </div>
  );
}

