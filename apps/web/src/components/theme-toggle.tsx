import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@pp-techs/bb-ui/components/toggle-group";
import { useTheme } from "next-themes";

/** next-themes keeps the choice in localStorage and toggles the `.dark` class on <html>. */
type Theme = "system" | "light" | "dark";
const THEMES: Theme[] = ["system", "light", "dark"];

const THEME_META: Record<Theme, { label: string; icon: typeof SunIcon }> = {
  system: { label: "System", icon: MonitorIcon },
  light: { label: "Light", icon: SunIcon },
  dark: { label: "Dark", icon: MoonIcon },
};

export function ThemeToggle({ "aria-labelledby": labelledBy }: { "aria-labelledby"?: string }) {
  const { theme = "system", setTheme } = useTheme();
  return (
    <ToggleGroup
      variant="outline"
      aria-label={labelledBy ? undefined : "Theme"}
      aria-labelledby={labelledBy}
      value={[theme]}
      onValueChange={([next]) => next && setTheme(next)}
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
