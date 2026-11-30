import type { ReactNode } from "react";

export const settingsSelectClass =
  "mt-1 w-full select-text rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3 py-2.5 text-xs text-[var(--color-ink)] focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-soft)]";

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
      <legend className="text-xs font-medium text-slate-700">{label}</legend>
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
    <div className="flex gap-1 rounded-lg border border-[#e3e4df] bg-[#f7f8f5] p-1">
      {options.map(([option, label]) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`flex-1 rounded-md px-3 py-2 text-xs font-medium transition ${
            value === option
              ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)] shadow-sm ring-1 ring-[var(--color-accent)]"
              : "text-slate-500 hover:text-slate-800"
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
    <div className="rounded-xl border border-[#e7e7e1] bg-[#fbfaf8] p-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.08em] text-slate-500">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-[var(--color-ink)]">
        {value ?? "…"}
      </p>
    </div>
  );
}
