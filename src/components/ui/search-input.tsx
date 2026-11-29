"use client";

import { Search, X } from "lucide-react";
import type { InputHTMLAttributes } from "react";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function SearchInput({
  value,
  onValueChange,
  containerClassName,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  containerClassName?: string;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("relative min-w-0", containerClassName)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone"
      />
      <Input
        {...props}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className={cn("bg-card pl-9", value ? "pr-9" : "", className)}
      />
      {value ? (
        <button
          type="button"
          aria-label={t("common.clear")}
          onClick={() => onValueChange("")}
          className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-stone transition-colors hover:bg-paper-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine/40"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
