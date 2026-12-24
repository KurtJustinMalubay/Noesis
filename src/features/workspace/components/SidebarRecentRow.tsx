import type { ReactNode } from "react";
import { LoaderCircle, Pin, type LucideIcon } from "lucide-react";

interface SidebarRecentRowProps {
  title: string;
  subtitle?: string;
  active: boolean;
  collapsed: boolean;
  pinned?: boolean;
  loading?: boolean;
  disabled?: boolean;
  progress?: number;
  icon?: LucideIcon;
  actions?: ReactNode;
  onSelect: () => void;
}

export function SidebarRecentRow({
  title,
  subtitle,
  active,
  collapsed,
  pinned = false,
  loading = false,
  disabled = false,
  progress,
  icon: Icon,
  actions,
  onSelect,
}: SidebarRecentRowProps) {
  const progressValue = progress ?? 0;
  const showProgress = progress !== undefined && !loading;

  return (
    <div
      className={`group relative flex items-center transition-[transform,opacity] ${
        active
          ? "bg-[var(--color-selected)] text-[var(--color-ink)]"
          : `text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] ${
              loading ? "bg-[var(--color-hover)]" : ""
            }`
      } -mx-2 w-[calc(100%+16px)] rounded-none ${collapsed ? "mb-0.5 justify-center" : ""}`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onSelect}
        title={collapsed ? title : undefined}
        aria-label={subtitle ? `${title}, ${subtitle}` : title}
        aria-current={active ? "page" : undefined}
        aria-busy={loading}
        className={`relative flex min-w-0 items-center overflow-hidden text-left ${
          collapsed
            ? "h-10 w-10 justify-center rounded-none"
            : "min-h-11 flex-1 gap-2.5 rounded-none px-[18px] py-2"
        }`}
      >
        {loading ? (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <LoaderCircle className="h-4 w-4 animate-spin text-[var(--color-accent)]" />
          </span>
        ) : active && Icon ? (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <Icon
              aria-hidden="true"
              className="h-4 w-4 text-[var(--color-accent)]"
            />
          </span>
        ) : (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                active
                  ? progressValue >= 1
                    ? "bg-[var(--color-success)]"
                    : progressValue > 0
                      ? "bg-[var(--color-accent)]"
                      : "bg-[var(--color-muted)]"
                  : "bg-[var(--color-border-strong)]"
              }`}
            />
          </span>
        )}
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-[var(--color-ink)]">
              {title}
            </span>
            {subtitle && (
              <span className="mt-0.5 block truncate text-[10px] text-[var(--color-muted)]">
                {subtitle}
              </span>
            )}
            {showProgress && (
              <span
                role="progressbar"
                aria-label={`${title} mastery progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progressValue * 100)}
                className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[var(--color-border)]"
              >
                <span
                  className="block h-full rounded-full bg-[var(--color-success)] transition-[width] duration-300 ease-[var(--ease-spring)]"
                  style={{ width: `${Math.round(progressValue * 100)}%` }}
                />
              </span>
            )}
          </span>
        )}
        {collapsed && showProgress && (
          <span
            aria-hidden="true"
            className="absolute bottom-0.5 left-1/2 h-0.5 w-6 -translate-x-1/2 overflow-hidden rounded-full bg-[var(--color-border)]"
          >
            <span
              className="block h-full rounded-full bg-[var(--color-success)]"
              style={{ width: `${Math.round(progressValue * 100)}%` }}
            />
          </span>
        )}
      </button>
      {collapsed && pinned && (
        <Pin
          className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-[var(--color-accent)]"
          aria-label={`Pinned ${title}`}
        />
      )}
      {!collapsed && actions && (
        <span className="mobile-action-reveal ml-auto mr-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          {actions}
        </span>
      )}
    </div>
  );
}





