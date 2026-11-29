"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { NameDotHint } from "@/components/mode-name";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  id,
  "aria-label": ariaLabel,
  triggerClassName,
  contentClassName,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string; hint?: string }[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  triggerClassName?: string;
  contentClassName?: string;
}) {
  const { t } = useI18n();
  return (
    <SelectPrimitive.Root
      value={value || undefined}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          "flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-md bg-paper px-3 text-left text-sm text-ink shadow-border transition-shadow",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine/35",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "data-[placeholder]:text-stone",
          triggerClassName,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <SelectPrimitive.Value placeholder={placeholder ?? t("common.select")} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="size-4 shrink-0 text-stone" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className={cn(
            "z-[80] max-h-72 overflow-hidden rounded-md bg-card text-ink shadow-popover",
            "min-w-[var(--radix-select-trigger-width)] w-max max-w-[min(20rem,calc(100vw-2rem))]",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95 duration-120",
            contentClassName,
          )}
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className={cn(
                  "relative flex min-h-9 cursor-pointer select-none items-center rounded-sm py-1.5 pr-8 pl-3 text-sm outline-none",
                  "whitespace-nowrap",
                  "data-[highlighted]:bg-paper-2 data-[highlighted]:text-ink",
                  "data-[state=checked]:text-ink",
                )}
              >
                <SelectPrimitive.ItemText>
                  {o.hint ? <NameDotHint name={o.label} hint={o.hint} /> : o.label}
                </SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex">
                  <Check className="size-3.5 text-moss" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
