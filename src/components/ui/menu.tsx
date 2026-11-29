"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

export type MenuItem = {
  label: string;
  onSelect: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
  hidden?: boolean;
};

export function ActionMenu({ label, items }: { label?: string; items: MenuItem[] }) {
  const { t } = useI18n();
  const visible = items.filter((i) => !i.hidden);

  if (visible.length === 0) return null;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 shrink-0"
          aria-label={label ?? t("common.moreActions")}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={cn(
            "z-[80] min-w-44 rounded-lg bg-card p-1 shadow-popover",
            "data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
            "data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95 duration-120",
          )}
        >
          {visible.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={() => item.onSelect()}
              className={cn(
                "flex h-9 w-full cursor-pointer select-none items-center rounded-md px-2.5 text-left text-sm outline-none transition-colors",
                item.tone === "danger"
                  ? "text-rose data-[highlighted]:bg-rose/10"
                  : "text-ink data-[highlighted]:bg-paper-2",
                "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
              )}
            >
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function MenuNote({ children }: { children: ReactNode }) {
  return <p className="px-2.5 py-1.5 text-xs text-stone">{children}</p>;
}
