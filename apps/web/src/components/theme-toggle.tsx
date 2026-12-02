import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { setTheme, THEMES, useTheme, type Theme } from "@/theme";

const THEME_META: Record<Theme, { label: string; icon: typeof SunIcon }> = {
  system: { label: "System", icon: MonitorIcon },
  light: { label: "Light", icon: SunIcon },
  dark: { label: "Dark", icon: MoonIcon },
};

export function ThemeToggle({ "aria-labelledby": labelledBy }: { "aria-labelledby"?: string }) {
  const theme = useTheme();
  return (
    <ToggleGroup
      variant="outline"
      aria-label={labelledBy ? undefined : "Theme"}
      aria-labelledby={labelledBy}
      value={[theme]}
      onValueChange={([next]) => next && setTheme(next as Theme)}
    >
      {THEMES.map((t) => {
        const { label, icon: Icon } = THEME_META[t];
        return (
          <ToggleGroupItem key={t} value={t}>
            <Icon />
            {label}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
