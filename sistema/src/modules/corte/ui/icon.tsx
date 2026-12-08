import type { LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";

// Todos los iconos con el mismo grosor de trazo (1.5) y currentColor.
// No mezclar librerías ni usar rellenos de color.
export function Icon({
  icon: LucideGlyph,
  size = 18,
  className,
}: {
  icon: LucideIcon;
  size?: number;
  className?: string;
}) {
  return (
    <LucideGlyph
      size={size}
      strokeWidth={1.5}
      className={cn("shrink-0", className)}
      aria-hidden="true"
    />
  );
}
