import type { DailyActivityDay } from "../types/gamification";

export type ShareCardKind = "streak" | "heatmap" | "space_seal";

export interface ShareCardPalette {
  canvas: string;
  raised: string;
  well: string;
  ink: string;
  muted: string;
  accent: string;
  streak: string;
  border: string;
}

export interface ShareCardData {
  kind: ShareCardKind;
  learnerName?: string;
  rankLabel: string;
  level: number;
  streakCount: number;
  longestStreak: number;
  totalXp: number;
  focusHours: number;
  /** Used for heatmap card. */
  heatmapDays?: DailyActivityDay[];
  /** Used for space_seal card. */
  spaceTitle?: string;
  conceptsMastered?: number;
  conceptsTotal?: number;
  dateLabel?: string;
}

function readThemePalette(): ShareCardPalette {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      canvas: "#f8f7f4",
      raised: "#ffffff",
      well: "#efede7",
      ink: "#191918",
      muted: "#5f5f59",
      accent: "#1f5e53",
      streak: "#c96a1b",
      border: "rgba(18, 24, 28, 0.12)",
    };
  }
  const el =
    document.querySelector<HTMLElement>(".app-shell[data-theme]") ??
    document.documentElement;
  const styles = window.getComputedStyle(el);
  const pick = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;

  return {
    canvas: pick("--surface-canvas", "#f8f7f4"),
    raised: pick("--surface-raised", "#ffffff"),
    well: pick("--surface-well", "#efede7"),
    ink: pick("--ink-1", "#191918"),
    muted: pick("--ink-3", "#5f5f59"),
    accent: pick("--color-accent", "#1f5e53"),
    streak: pick("--color-streak", "#c96a1b"),
    border: pick("--border-strong", "rgba(18,24,28,0.16)"),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  data: ShareCardData
): void {
  const width = 1080;
  const height = 1080;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const palette = readThemePalette();
  const dateLabel =
    data.dateLabel ??
    new Date().toLocaleDateString(undefined, {
      month: "long",
      day: "numeric",
      year: "numeric",
    });

  // Outer canvas background
  ctx.fillStyle = palette.canvas;
  ctx.fillRect(0, 0, width, height);

  // Subtle archival frame
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  // Inner raised postcard
  drawRoundedRect(ctx, 84, 84, width - 168, height - 168, 28);
  ctx.fillStyle = palette.raised;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header brand line
  ctx.fillStyle = palette.muted;
  ctx.font = '600 22px "Inter Variable", system-ui, sans-serif';
  ctx.fillText("NOESIS · SCHOLAR'S FOLIO", 148, 168);

  ctx.textAlign = "right";
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(dateLabel, width - 148, 168);
  ctx.textAlign = "left";

  // Hairline divider
  ctx.beginPath();
  ctx.moveTo(148, 200);
  ctx.lineTo(width - 148, 200);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (data.kind === "heatmap" && data.heatmapDays?.length) {
    ctx.fillStyle = palette.accent;
    ctx.font = '600 22px "Inter Variable", system-ui, sans-serif';
    ctx.fillText("12-WEEK STUDY RHYTHM", 148, 290);

    ctx.fillStyle = palette.ink;
    ctx.font = '500 72px "Newsreader Variable", Georgia, serif';
    ctx.fillText(`${data.streakCount}-day streak`, 148, 376);

    ctx.fillStyle = palette.muted;
    ctx.font = '400 28px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(
      `Lv ${data.level} ${data.rankLabel} · ${data.totalXp.toLocaleString()} XP total`,
      148,
      430
    );

    // Draw 12 columns x 7 rows heatmap
    const days = data.heatmapDays.slice(-84);
    const cellSize = 48;
    const gap = 14;
    const gridW = 12 * cellSize + 11 * gap;
    const startX = Math.round((width - gridW) / 2);
    const startY = 486;
    days.forEach((day, idx) => {
      const col = Math.floor(idx / 7);
      const row = idx % 7;
      const x = startX + col * (cellSize + gap);
      const y = startY + row * (cellSize + gap);
      const ratio = day.dailyGoal > 0 ? day.xpEarned / day.dailyGoal : 0;

      ctx.fillStyle =
        day.freezeUsed
          ? "#8bb8d0"
          : ratio >= 1
            ? palette.accent
            : ratio >= 0.4
              ? palette.streak
              : ratio > 0
                ? `${palette.streak}88`
                : palette.well;
      drawRoundedRect(ctx, x, y, cellSize, cellSize, 10);
      ctx.fill();

      if (day.warmupCompleted) {
        ctx.beginPath();
        ctx.arc(x + cellSize / 2, y + cellSize / 2, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
    });
  } else if (data.kind === "space_seal") {
    ctx.fillStyle = palette.accent;
    ctx.font = '600 22px "Inter Variable", system-ui, sans-serif';
    ctx.fillText("STUDY SPACE SEAL", 148, 300);

    // Wax seal circle
    ctx.beginPath();
    ctx.arc(width / 2, 470, 96, 0, Math.PI * 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.strokeStyle = palette.raised;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = '600 54px "Newsreader Variable", Georgia, serif';
    ctx.fillText("100%", width / 2, 488);

    ctx.fillStyle = palette.ink;
    ctx.font = '500 58px "Newsreader Variable", Georgia, serif';
    ctx.fillText(
      (data.spaceTitle ?? "Study Space").slice(0, 26),
      width / 2,
      660
    );

    ctx.fillStyle = palette.muted;
    ctx.font = '400 28px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(
      `${data.conceptsMastered ?? 0}/${data.conceptsTotal ?? 0} concepts mastered`,
      width / 2,
      718
    );
    ctx.textAlign = "left";
  } else {
    ctx.fillStyle = palette.streak;
    ctx.font = '600 22px "Inter Variable", system-ui, sans-serif';
    ctx.fillText("HABIT MILESTONE", 148, 310);

    ctx.textAlign = "center";
    ctx.fillStyle = palette.streak;
    ctx.font = '600 180px "Newsreader Variable", Georgia, serif';
    ctx.fillText(`${data.streakCount}`, width / 2, 510);

    ctx.fillStyle = palette.ink;
    ctx.font = '500 48px "Newsreader Variable", Georgia, serif';
    ctx.fillText(
      data.streakCount === 1 ? "Day of Steady Study" : "Consecutive Days of Study",
      width / 2,
      588
    );

    ctx.fillStyle = palette.muted;
    ctx.font = '400 28px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(
      `Lv ${data.level} ${data.rankLabel} · Best ${data.longestStreak}d · ${data.totalXp.toLocaleString()} XP`,
      width / 2,
      650
    );
    ctx.textAlign = "left";
  }

  // Footer hairline + learner mark
  ctx.beginPath();
  ctx.moveTo(148, 864);
  ctx.lineTo(width - 148, 864);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = palette.ink;
  ctx.font = '500 26px "Inter Variable", system-ui, sans-serif';
  ctx.fillText(data.learnerName?.trim() || "Dedicated Scholar", 148, 916);

  ctx.textAlign = "right";
  ctx.fillStyle = palette.muted;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(`${data.focusHours.toFixed(1)}h deep focus`, width - 148, 916);
  ctx.textAlign = "left";
}
