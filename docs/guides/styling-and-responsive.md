# Styling and responsive behavior

The app uses Tailwind utility classes plus global CSS in `src/index.css` and a small mobile-header stylesheet. Prefer existing design tokens and patterns over ad-hoc colors/sizes.

## Files and entry points

- `src/index.css` �?" Tailwind layers, CSS variables (tokens), themes, fonts, base element styles, shared component classes, animations, and responsive overrides.
- `src/styles/mobile-header.css` �?" mobile app header layout/styles (imported by `src/index.css`).
- `tailwind.config.js` �?" Tailwind config.
- `src/App.tsx` �?" sets `data-theme` / `data-font` / motion attributes and owns top-level shell layout.

## Design tokens

Define/reuse tokens in `:root` and theme blocks in `src/index.css`. Common tokens:

- Surfaces/text: `--color-app-bg`, `--color-canvas`, `--color-panel`, `--color-panel-subtle`, `--color-sidebar`, `--color-ink`, `--color-muted`
- Borders/focus: `--color-border`, `--color-border-strong`, `--color-focus-ring`
- Accent/status: `--color-accent`, `--color-accent-button`, `--color-accent-foreground`, `--color-success`, `--color-warning`
- Shadows/radius: `--shadow-card`, `--shadow-floating`, `--shadow-popover`, `--radius-card`, `--radius-control`, `--radius-pill`
- Z-index layers: `--z-base`, `--z-canvas-toolbar`, `--z-popover`, `--z-drawer`, `--z-mobile-backdrop`, `--z-mobile-drawer`, `--z-modal`, `--z-guide`, `--z-confirm`, `--z-toast`
- Motion: `--motion-duration-*`, `--ease-*`

Use tokens via Tailwind arbitrary values (e.g. `bg-[var(--color-panel)]`, `z-[var(--z-modal)]`) or CSS. Do not hardcode new hex colors when an existing token fits.

## Themes and fonts

- Themes are applied with `data-theme="..."` on the app root. Dark/light behavior is driven by theme blocks in `src/index.css` (`color-scheme`, token overrides).
- Fonts are applied with `data-font="..."` (`geometric`, `editorial`, `hyperlegible`, `monospace`) and map to `--font-ui` / `--font-lesson` / `--font-mono`.
- When adding UI, verify it in at least one light and one dark theme (token contrast depends on theme).

## Breakpoints and responsive rules

Primary breakpoints used in CSS:

- `@media (max-width: 760px)` �?" mobile shell layout. This matches the JS shell breakpoint (`SHELL_BREAKPOINT = 760` in `src/App.tsx`).
- `@media (max-width: 520px)` �?" tighter small-phone layout adjustments.
- `@media (max-width: 420px)` �?" very small screens (e.g. hides secondary canvas history controls).

Touch-specific rules:

- `@media (hover: none), (pointer: coarse)` reveals touch targets that are hover-only on desktop (e.g. `.touch-reveal`, `.mobile-action-control`) and enforces minimum touch size.

Guidelines:

- Prefer existing breakpoints; add a new breakpoint only when 760/520/420 cannot express the layout need.
- Keep mobile behavior aligned between JS and CSS (if JS gates layout at 760px, CSS should do the same).
- Use `100dvh` for mobile full-height shells/panels where appropriate; there is a `@supports not (height: 100dvh)` fallback in `src/index.css`.

## Mobile shell / safe areas

- The app shell uses safe-area insets for top/bottom bars and mobile drawers (`env(safe-area-inset-*)`).
- Mobile navigation is a drawer (`#app-sidebar-navigation`) controlled by app state; the backdrop is `.mobile-sidebar-backdrop`.
- Android-specific shell adjustments use `[data-android-app="true"]`.
- When adding fixed/absolute mobile UI, include safe-area padding/margins so controls are not obscured by notches/home indicators.

## Z-index and layers

- Use the `--z-*` tokens for stacking order. Do not invent large arbitrary z-index values.
- Known layers (low -> high): base/canvas toolbar -> popover -> drawer -> mobile backdrop/drawer -> modal -> guide -> confirm -> toast.
- Popovers/menus inside scroll containers must account for clipping; prefer existing popover patterns.

## Motion

- Motion is tokenized (`--motion-duration-*`, `--ease-*`) and has reduced-motion handling.
- Respect `prefers-reduced-motion` and the app's `data-reduced-motion` / motion-profile attributes.
- Avoid adding always-on animations; gate non-essential motion and keep transitions short.

## Do / don't

**Do**

- Reuse existing CSS variables and component classes before adding new ones.
- Keep styles close to existing patterns (Tailwind utilities for layout/spacing; global CSS for shared primitives/themes).
- Test with long text, narrow widths, and touch mode.
- Keep interactive controls at least 44px on touch layouts (see existing mobile/touch rules).

**Don't**

- Don't hardcode colors that bypass theme tokens.
- Don't use one-off z-indexes that fight the modal/toast/guide stack.
- Don't rely on hover-only affordances without a touch/coarse-pointer fallback.
- Don't change global selectors broadly without checking modals, lesson reader, tutor drawer, canvas toolbar, and settings mobile layout.
