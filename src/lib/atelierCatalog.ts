import type { AtelierCategory } from "../types/gamification";
import { STREAK_FREEZE_INK_COST } from "./gamification";

export type SoundPackId = "default" | "woodblock" | "felt_piano" | "mechanical";

export type ProfileCrestId =
  | "none"
  | "archival_ring"
  | "laurel"
  | "compass_rose"
  | "wax_border";

export interface AtelierItemDefinition {
  id: string;
  category: AtelierCategory;
  name: string;
  description: string;
  costInk: number;
  /** Associated theme ID for theme items. */
  themeId?: string;
  /** Associated sound pack ID for sound items. */
  soundPackId?: SoundPackId;
  /** Associated crest ID for crest items. */
  crestId?: ProfileCrestId;
  /** Preview swatch trio [canvas, raised, accent] for themes. */
  swatches?: readonly [string, string, string];
  repeatable?: boolean;
}

export const ATELIER_ITEMS: readonly AtelierItemDefinition[] = [
  // Utility
  {
    id: "utility:streak_freeze",
    category: "utility",
    name: "Streak Freeze",
    description: "Automatically protects your streak on one missed day (max 3 saved).",
    costInk: STREAK_FREEZE_INK_COST,
    repeatable: true,
  },
  // Unlockable Archival Themes
  {
    id: "theme:matcha-parchment",
    category: "theme",
    name: "Matcha Parchment",
    description: "Muted tea-leaf light surface paired with botanical ink.",
    costInk: 120,
    themeId: "matcha-parchment",
    swatches: ["#f2f4ec", "#fcfdf9", "#3f6a46"],
  },
  {
    id: "theme:sepia-manuscript",
    category: "theme",
    name: "Sepia Manuscript",
    description: "Aged archival cream paper with deep walnut ink.",
    costInk: 150,
    themeId: "sepia-manuscript",
    swatches: ["#f5ecda", "#fcf7ec", "#7a4b25"],
  },
  {
    id: "theme:midnight-indigo",
    category: "theme",
    name: "Midnight Indigo",
    description: "Deep ink-blue reading room dark theme with brass accent.",
    costInk: 180,
    themeId: "midnight-indigo",
    swatches: ["#141926", "#1d2436", "#d8a85e"],
  },
  {
    id: "theme:terracotta-folio",
    category: "theme",
    name: "Terracotta Folio",
    description: "Warm clay-toned paper and crisp burnt-sienna accents.",
    costInk: 200,
    themeId: "terracotta-folio",
    swatches: ["#f6eee8", "#fffaf6", "#9f4d34"],
  },
  // Synthesized Sound Packs
  {
    id: "sound:woodblock",
    category: "sound",
    name: "Warm Woodblock",
    description: "Percussive bamboo and temple-block feedback tones.",
    costInk: 80,
    soundPackId: "woodblock",
  },
  {
    id: "sound:felt_piano",
    category: "sound",
    name: "Soft Felt Piano",
    description: "Quiet damped harmonic chords for calm evening study.",
    costInk: 120,
    soundPackId: "felt_piano",
  },
  {
    id: "sound:mechanical",
    category: "sound",
    name: "Fountain & Type",
    description: "Crisp typewriter clicks and subtle bell completions.",
    costInk: 120,
    soundPackId: "mechanical",
  },
  // Profile & Share Card Crests
  {
    id: "crest:archival_ring",
    category: "crest",
    name: "Archival Double Ring",
    description: "Fine ruled double border for your profile & share cards.",
    costInk: 60,
    crestId: "archival_ring",
  },
  {
    id: "crest:laurel",
    category: "crest",
    name: "Scholar Laurel",
    description: "Botanical crest marking consistent study mastery.",
    costInk: 90,
    crestId: "laurel",
  },
  {
    id: "crest:compass_rose",
    category: "crest",
    name: "Compass Rose",
    description: "Cartographer mark for completed exam campaigns.",
    costInk: 100,
    crestId: "compass_rose",
  },
] as const;

export const ATELIER_THEME_IDS = new Set([
  "matcha-parchment",
  "sepia-manuscript",
  "midnight-indigo",
  "terracotta-folio",
]);

export function getAtelierItemById(id: string): AtelierItemDefinition | undefined {
  return ATELIER_ITEMS.find((item) => item.id === id);
}

export function getAtelierThemeItem(themeId: string): AtelierItemDefinition | undefined {
  return ATELIER_ITEMS.find(
    (item) => item.category === "theme" && item.themeId === themeId
  );
}
