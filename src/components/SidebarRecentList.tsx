import { Fragment, type ReactNode } from "react";
import { SidebarSectionHeader } from "./SidebarSectionHeader";

interface SidebarRecentListProps<T> {
  items: T[];
  getKey: (item: T) => string;
  isPinned: (item: T) => boolean;
  sidebarCollapsed: boolean;
  recentCollapsed: boolean;
  onRecentCollapsedChange: (collapsed: boolean) => void;
  renderItem: (item: T, isPinned: boolean) => ReactNode;
  recentFooter?: ReactNode;
  emptyState?: ReactNode;
}

export function SidebarRecentList<T>({
  items,
  getKey,
  isPinned,
  sidebarCollapsed,
  recentCollapsed,
  onRecentCollapsedChange,
  renderItem,
  recentFooter,
  emptyState,
}: SidebarRecentListProps<T>) {
  const pinnedItems = items.filter(isPinned);
  const recentItems = items.filter((item) => !isPinned(item));
  const visibleItems =
    sidebarCollapsed || !recentCollapsed
      ? [...pinnedItems, ...recentItems]
      : pinnedItems;

  return (
    <>
      {visibleItems.map((item, index) => {
        const itemIsPinned = isPinned(item);
        const previousItem = visibleItems[index - 1];
        const beginsGroup =
          index === 0 ||
          (previousItem !== undefined &&
            isPinned(previousItem) !== itemIsPinned);

        return (
          <Fragment key={getKey(item)}>
            {!sidebarCollapsed &&
              beginsGroup &&
              (itemIsPinned ? (
                <h3 className="px-2.5 pb-1 pt-2 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted)]">
                  Pinned
                </h3>
              ) : (
                <SidebarSectionHeader
                  label="Recent"
                  expanded={!recentCollapsed}
                  onToggle={() =>
                    onRecentCollapsedChange(!recentCollapsed)
                  }
                />
              ))}
            {renderItem(item, itemIsPinned)}
          </Fragment>
        );
      })}
      {!sidebarCollapsed && recentCollapsed && recentItems.length > 0 && (
        <SidebarSectionHeader
          label="Recent"
          expanded={false}
          onToggle={() => onRecentCollapsedChange(false)}
        />
      )}
      {!sidebarCollapsed && !recentCollapsed && recentItems.length > 0
        ? recentFooter
        : null}
      {!sidebarCollapsed && items.length === 0 ? emptyState : null}
    </>
  );
}
