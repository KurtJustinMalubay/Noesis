import type { ReactNode } from "react";

export const settingsSelectClass =
  "mt-1.5 w-full select-text rounded-control border border-hairline bg-well px-3 py-2 text-[13px] text-ink-1 placeholder:text-ink-4 transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft";

export const settingsDropdownClass = `${settingsSelectClass} settings-dropdown appearance-none pr-9`;

export function SettingsSection({
  id,
  title,
  description,
  divided = false,
  children,
  className = "",
}: {
  id?: string;
  title: string;
  description?: string;
  divided?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`${divided ? "border-t border-hairline pt-5" : ""} ${className}`}
    >
      <div>
        <h3
          id={id}
          className="text-[14px] font-semibold tracking-[-0.01em] text-ink-1"
        >
          {title}
        </h3>
        {description && (
          <p className="mt-1 text-[13px] leading-5 text-ink-2">
            {description}
          </p>
        )}
      </div>
      <div className="mt-2 divide-y divide-hairline">{children}</div>
    </section>
  );
}

export function SettingsRow({
  label,
  description,
  htmlFor,
  labelId,
  descriptionId,
  disabled = false,
  align = "center",
  action,
  extra,
}: {
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  labelId?: string;
  descriptionId?: string;
  disabled?: boolean;
  align?: "center" | "start";
  action: ReactNode;
  extra?: ReactNode;
}) {
  const copy = (
    <>
      <span
        id={labelId}
        className="block text-[14px] font-medium leading-5 text-ink-1"
      >
        {label}
      </span>
      {description && (
        <span
          id={descriptionId}
          className="mt-0.5 block text-[13px] leading-5 text-ink-2"
        >
          {description}
        </span>
      )}
    </>
  );

  return (
    <div className="py-3.5">
      <div
        className={`flex justify-between gap-4 ${
          align === "start" ? "items-start" : "items-center"
        }`}
      >
        {htmlFor ? (
          <label
            htmlFor={htmlFor}
            className={`min-w-0 flex-1 ${
              disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
            }`}
          >
            {copy}
          </label>
        ) : (
          <div className="min-w-0 flex-1">{copy}</div>
        )}
        <div className={`shrink-0 ${align === "start" ? "pt-0.5" : ""}`}>
          {action}
        </div>
      </div>
      {extra}
    </div>
  );
}

export function SettingsField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-[13px] font-medium text-ink-1">{label}</legend>
      <div className="mt-1">{children}</div>
    </fieldset>
  );
}

export function SegmentedSetting({
  value,
  options,
  onChange,
  className = "",
}: {
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div
      className={`flex gap-0.5 rounded-control border border-hairline bg-well p-0.5 ${className}`}
    >
      {options.map(([option, label]) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`min-h-11 flex-1 rounded-xs px-3 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] shell:min-h-8 ${
            value === option
              ? "border border-hairline bg-raised text-ink-1 shadow-card"
              : "border border-transparent text-ink-2 hover:text-ink-1"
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
    <div className="min-w-0 py-1">
      <p className="text-[12px] text-ink-3">{label}</p>
      <p className="mt-0.5 font-mono text-[16px] font-medium tabular-nums text-ink-1">
        {value ?? "—"}
      </p>
    </div>
  );
}

