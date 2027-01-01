import type { ComponentType } from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  GraduationCap,
  Home,
  Layers,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Network,
  RefreshCw,
  RotateCcw,
  Route,
  Settings,
  SlidersHorizontal,
  Trash2,
  Trophy,
  UserRound,
  X,
  Zap,
  type LucideProps,
} from "lucide-react";

export const ICON_STROKE_WIDTH = 1.85;

export const ICON_SIZE_CLASSES = {
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
} as const;

export type IconSize = keyof typeof ICON_SIZE_CLASSES;

/** Canonical 1-concept = 1-icon registry enforced across Noesis. */
export const NOESIS_ICONS = {
  home: Home,
  study: BookOpen,
  learn: GraduationCap,
  pathMode: Route,
  mapMode: Network,
  review: Layers,
  repair: RefreshCw,
  restore: RotateCcw,
  vault: Database,
  expand: Maximize2,
  collapse: Minimize2,
  tutor: MessageSquareText,
  profile: UserRound,
  settings: Settings,
  drawerSettings: SlidersHorizontal,
  time: Clock,
  mastered: CheckCircle2,
  checkpoint: Trophy,
  xp: Zap,
  quiz: ClipboardCheck,
  close: X,
  delete: Trash2,
} as const;

export interface AppIconProps extends Omit<LucideProps, "size"> {
  icon: ComponentType<LucideProps>;
  size?: IconSize;
}

export function AppIcon({
  icon: IconComponent,
  size = "md",
  strokeWidth = ICON_STROKE_WIDTH,
  className = "",
  ...rest
}: AppIconProps) {
  return (
    <IconComponent
      strokeWidth={strokeWidth}
      aria-hidden={rest["aria-label"] ? undefined : true}
      className={`shrink-0 ${ICON_SIZE_CLASSES[size]} ${className}`}
      {...rest}
    />
  );
}
