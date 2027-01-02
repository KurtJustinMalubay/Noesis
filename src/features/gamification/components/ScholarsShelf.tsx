import { useState } from "react";
import {
  SHELF_KEEPSAKES,
  type MilestoneStats,
} from "../../../lib/milestones";

export interface ScholarsShelfProps {
  stats: MilestoneStats;
}

function KeepsakeGlyph({ id, unlocked }: { id: string; unlocked: boolean }) {
  const stroke = unlocked ? "var(--color-accent)" : "var(--ink-4)";
  const accent = unlocked ? "var(--color-streak)" : "var(--ink-4)";
  const opacity = unlocked ? 1 : 0.36;

  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      style={{ opacity }}
    >
      {id === "compass" && (
        <>
          <circle cx="16" cy="16" r="10" stroke={stroke} strokeWidth="1.75" />
          <polygon points="16,9 19,16 16,23 13,16" fill={accent} />
          <circle cx="16" cy="16" r="1.6" fill="var(--surface-raised)" />
        </>
      )}
      {id === "inkwell" && (
        <>
          <rect x="10" y="13" width="12" height="12" rx="3" stroke={stroke} strokeWidth="1.75" fill={unlocked ? "color-mix(in srgb, var(--color-accent) 22%, transparent)" : "none"} />
          <rect x="12.5" y="8" width="7" height="5" rx="1" stroke={stroke} strokeWidth="1.5" />
          <line x1="12" y1="20" x2="20" y2="20" stroke={accent} strokeWidth="1.5" />
        </>
      )}
      {id === "sandglass" && (
        <>
          <line x1="10" y1="7" x2="22" y2="7" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" />
          <line x1="10" y1="25" x2="22" y2="25" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" />
          <path d="M11 7 L16 16 L21 7 M11 25 L16 16 L21 25" stroke={stroke} strokeWidth="1.6" />
          <path d="M13 24 L16 19 L19 24 Z" fill={accent} />
        </>
      )}
      {id === "wax_seal" && (
        <>
          <circle cx="16" cy="16" r="9" fill={unlocked ? "color-mix(in srgb, var(--color-streak) 26%, transparent)" : "none"} stroke={accent} strokeWidth="1.75" />
          <circle cx="16" cy="16" r="5.5" stroke={stroke} strokeWidth="1.25" strokeDasharray="2 2" />
          <path d="M13.5 16 L15.5 18 L19 14" stroke={accent} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {id === "quill" && (
        <>
          <path d="M23 7 C17 8 11 14 9 23 L13 19 C17 19 22 14 23 7 Z" stroke={stroke} strokeWidth="1.65" fill={unlocked ? "color-mix(in srgb, var(--color-accent) 18%, transparent)" : "none"} />
          <line x1="8" y1="25" x2="19" y2="12" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {id === "tome" && (
        <>
          <rect x="8" y="8" width="16" height="16" rx="2" stroke={stroke} strokeWidth="1.75" fill={unlocked ? "color-mix(in srgb, var(--color-accent) 18%, transparent)" : "none"} />
          <line x1="12.5" y1="8" x2="12.5" y2="24" stroke={accent} strokeWidth="1.5" />
          <line x1="15.5" y1="13" x2="20.5" y2="13" stroke={stroke} strokeWidth="1.35" strokeLinecap="round" />
        </>
      )}
      {id === "astrolabe" && (
        <>
          <circle cx="16" cy="16" r="10" stroke={stroke} strokeWidth="1.6" />
          <ellipse cx="16" cy="16" rx="10" ry="4.5" stroke={accent} strokeWidth="1.3" transform="rotate(-25 16 16)" />
          <circle cx="16" cy="16" r="2" fill={accent} />
        </>
      )}
      {id === "fern" && (
        <>
          <path d="M16 25 V9" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M16 21 C12 20 11 17 11 17 M16 21 C20 20 21 17 21 17 M16 16 C12 15 11.5 12.5 11.5 12.5 M16 16 C20 15 20.5 12.5 20.5 12.5 M16 11.5 C14 10.5 13 8.5 13 8.5 M16 11.5 C18 10.5 19 8.5 19 8.5" stroke={stroke} strokeWidth="1.45" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function ScholarsShelf({ stats }: ScholarsShelfProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const unlockedCount = SHELF_KEEPSAKES.filter((k) => k.isUnlocked(stats)).length;
  const selectedItem = SHELF_KEEPSAKES.find((k) => k.id === selectedId) ?? null;
  const topRow = SHELF_KEEPSAKES.slice(0, 4);
  const bottomRow = SHELF_KEEPSAKES.slice(4);

  const renderItem = (item: (typeof SHELF_KEEPSAKES)[number]) => {
    const unlocked = item.isUnlocked(stats);
    const isSelected = selectedId === item.id;
    return (
      <button
        key={item.id}
        type="button"
        data-compact-control="true"
        onClick={() => setSelectedId((prev) => (prev === item.id ? null : item.id))}
        title={`${item.title} — ${unlocked ? "Collected" : item.unlockLabel}`}
        aria-pressed={isSelected}
        className="flex flex-col items-center gap-1 rounded-control p-0.5 text-center transition-colors hover:bg-[var(--color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
      >
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-card border transition-colors ${
            unlocked
              ? "border-strong-line bg-raised shadow-card"
              : "border-dashed border-hairline bg-well/60"
          } ${isSelected ? "ring-2 ring-[var(--color-focus-ring)]" : ""}`}
        >
          <KeepsakeGlyph id={item.id} unlocked={unlocked} />
        </div>
        <span
          className={`line-clamp-2 min-h-[2.4em] max-w-full break-words text-[10.5px] leading-[1.2] ${
            unlocked ? "font-medium text-ink-1" : "text-ink-4"
          }`}
        >
          {item.title}
        </span>
      </button>
    );
  };

  return (
    <div className="rounded-card border border-hairline bg-canvas px-4 pt-4 pb-3">
      <div className="mb-3 flex items-center justify-between text-[12px]">
        <span className="font-semibold text-ink-1">Scholar&apos;s Shelf</span>
        <span className="font-mono tabular-nums text-ink-3">
          {unlockedCount}/{SHELF_KEEPSAKES.length} keepsakes
        </span>
      </div>

      {/* Mobile: 2 shelf rows of 4 keepsakes, each with its own shelf plank */}
      <div className="flex flex-col gap-3 shell:hidden">
        <div>
          <div className="grid grid-cols-4 gap-2">
            {topRow.map(renderItem)}
          </div>
          <div
            aria-hidden="true"
            className="mt-1.5 h-1.5 w-full rounded-full bg-[color-mix(in_srgb,var(--border-strong)_65%,var(--surface-well))]"
          />
        </div>
        <div>
          <div className="grid grid-cols-4 gap-2">
            {bottomRow.map(renderItem)}
          </div>
          <div
            aria-hidden="true"
            className="mt-1.5 h-1.5 w-full rounded-full bg-[color-mix(in_srgb,var(--border-strong)_65%,var(--surface-well))]"
          />
        </div>
      </div>

      {/* Desktop: single shelf row of 8 keepsakes */}
      <div className="hidden shell:block">
        <div className="grid grid-cols-8 gap-3">
          {SHELF_KEEPSAKES.map(renderItem)}
        </div>
        <div
          aria-hidden="true"
          className="mt-2 h-1.5 w-full rounded-full bg-[color-mix(in_srgb,var(--border-strong)_65%,var(--surface-well))]"
        />
      </div>

      {selectedItem && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-control border border-hairline bg-raised px-3 py-2 text-[12px]">
          <span className="font-medium text-ink-1">{selectedItem.title}</span>
          <span className={selectedItem.isUnlocked(stats) ? "text-success" : "text-ink-3"}>
            {selectedItem.isUnlocked(stats) ? "Collected" : selectedItem.unlockLabel}
          </span>
        </div>
      )}
    </div>
  );
}
