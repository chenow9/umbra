import { createFileRoute } from "@tanstack/react-router";
import { SystemPage, type SettingsTab } from "@/components/pages/system-page";

export const Route = createFileRoute("/settings")({
  validateSearch: (raw: Record<string, unknown>): { tab?: SettingsTab } => ({
    tab: raw.tab === "auth" || raw.tab === "locale" || raw.tab === "theme" ? raw.tab : undefined,
  }),
  component: SystemPage,
});
