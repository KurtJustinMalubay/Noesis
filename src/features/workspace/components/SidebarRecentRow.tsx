import type { ReactNode } from "react";
import { LoaderCircle, Pin, type LucideIcon } from "lucide-react";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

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
      className={`group relative flex w-full items-center rounded-control transition-colors ${
        active
          ? "bg-[var(--color-selected)] text-ink-1"
          : `text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 ${
              loading ? "bg-[var(--color-hover)]" : ""
            }`
      } ${collapsed ? "mb-0.5 justify-center" : ""}`}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={onSelect}
        title={collapsed ? title : undefined}
        aria-label={subtitle ? `${title}, ${subtitle}` : title}
        aria-current={active ? "page" : undefined}
        aria-busy={loading}
        className={`relative flex min-w-0 items-center overflow-hidden rounded-control text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] ${
          collapsed
            ? "mx-auto h-9 w-9 justify-center"
            : "min-h-11 flex-1 gap-2 px-2.5 py-1.5 shell:min-h-8"
        }`}
      >
        {loading ? (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <LoaderCircle
              className="h-3.5 w-3.5 animate-spin text-accent"
              strokeWidth={ICON_STROKE_WIDTH}
            />
          </span>
        ) : active && Icon ? (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <Icon
              aria-hidden="true"
              className="h-3.5 w-3.5 text-accent"
              strokeWidth={ICON_STROKE_WIDTH}
            />
          </span>
        ) : (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                active
                  ? progressValue >= 1
                    ? "bg-success"
                    : progressValue > 0
                      ? "bg-accent"
                      : "bg-ink-3"
                  : "bg-ink-4"
              }`}
            />
          </span>
        )}
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium leading-snug text-ink-1">
              {title}
            </span>
            {subtitle && (
              <span className="mt-0.5 block truncate text-[12px] leading-snug text-ink-3">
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
                className="mt-1.5 block h-1 overflow-hidden rounded-full bg-well"
              >
                <span
                  className="block h-full rounded-full bg-success transition-[width] duration-300 ease-[var(--ease-spring)]"
                  style={{ width: `${Math.round(progressValue * 100)}%` }}
                />
              </span>
            )}
          </span>
        )}
        {collapsed && showProgress && (
          <span
            aria-hidden="true"
            className="absolute bottom-0.5 left-1/2 h-1 w-5 -translate-x-1/2 overflow-hidden rounded-full bg-well"
          >
            <span
              className="block h-full rounded-full bg-success"
              style={{ width: `${Math.round(progressValue * 100)}%` }}
            />
          </span>
        )}
      </button>
      {collapsed && pinned && (
        <Pin
          className="absolute right-0.5 top-0.5 h-2.5 w-2.5 text-accent"
          strokeWidth={ICON_STROKE_WIDTH}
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





