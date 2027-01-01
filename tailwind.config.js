/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      screens: {
        shell: "760px",
      },
      fontFamily: {
        sans: ["var(--font-ui)"],
        serif: ["var(--font-serif)"],
        lesson: ["var(--font-lesson)"],
        mono: ["var(--font-mono)"],
      },
      colors: {
        rail: "var(--surface-rail)",
        canvas: "var(--surface-canvas)",
        raised: "var(--surface-raised)",
        well: "var(--surface-well)",
        overlay: "var(--surface-overlay)",
        hairline: "var(--border-hairline)",
        "strong-line": "var(--border-strong)",
        "ink-1": "var(--ink-1)",
        "ink-2": "var(--ink-2)",
        "ink-3": "var(--ink-3)",
        "ink-4": "var(--ink-4)",
        accent: "var(--color-accent)",
        "accent-btn": "var(--color-accent-button)",
        "accent-fg": "var(--color-accent-foreground)",
        "accent-soft": "var(--color-accent-soft)",
        success: "var(--color-success)",
        warning: "var(--color-warning)",
        danger: "var(--color-danger)",
        streak: "var(--color-streak)",
        "streak-soft": "var(--color-streak-soft)",
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        control: "var(--radius-control)",
        card: "var(--radius-card)",
        modal: "var(--radius-modal)",
        sheet: "var(--radius-sheet)",
      },
      boxShadow: {
        card: "var(--shadow-card)",
        "card-hover": "var(--shadow-card-hover)",
        overlay: "var(--shadow-overlay)",
      },
    },
  },
  plugins: [],
};
