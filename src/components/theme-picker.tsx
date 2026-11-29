"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/app-providers";
import type { ThemePreference } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const options: { id: ThemePreference; labelKey: string; icon: typeof Sun }[] = [
  { id: "system", labelKey: "theme.system", icon: Monitor },
  { id: "yueying", labelKey: "theme.light", icon: Sun },
  { id: "moye", labelKey: "theme.dark", icon: Moon },
];

export function ThemePicker() {
  const { preference, setThemePreference } = useTheme();
  const { t } = useI18n();
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-card p-5 shadow-card">
      <div>
        <h2 className="text-base font-medium">{t("theme.title")}</h2>
        <p className="mt-1 text-sm text-stone">{t("theme.hint")}</p>
      </div>
      <div role="group" aria-label={t("theme.group")} className="flex flex-wrap gap-2">
        {options.map((item) => {
          const Icon = item.icon;
          const active = preference === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              className={cn(
                "flex h-10 items-center gap-2 rounded-md border px-3.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine/40",
                active
                  ? "border-pine bg-pine-soft font-medium text-pine"
                  : "border-line text-ink-soft hover:bg-paper-2 hover:text-ink",
              )}
              onClick={() => setThemePreference(item.id)}
            >
              <Icon className="size-4" />
              {t(item.labelKey)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
