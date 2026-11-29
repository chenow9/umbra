"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { createContext, useContext, useEffect, type ComponentProps, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const InlineSheetContext = createContext(false);

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export function InlineSheetPane({
  className,
  label,
  onClose,
  children,
}: {
  className?: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[role="dialog"]:not([data-workspace-inspector="true"])')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <InlineSheetContext.Provider value={true}>
      <aside
        role="dialog"
        aria-label={label}
        data-workspace-inspector="true"
        className={cn("relative flex flex-col", className)}
      >
        {children}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-2.5 right-2.5 inline-flex size-9 items-center justify-center rounded-md bg-paper-2 text-ink-soft transition-colors hover:bg-line hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine/40"
        >
          <X className="size-4" />
          <span className="sr-only">{t("common.close")}</span>
        </button>
      </aside>
    </InlineSheetContext.Provider>
  );
}

export function SheetContent({
  className,
  children,
  side = "left",
  overlay = true,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  side?: "left" | "right";
  overlay?: boolean;
}) {
  const { t } = useI18n();
  return (
    <DialogPrimitive.Portal>
      {overlay ? (
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px] pointer-events-auto data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 duration-150" />
      ) : null}
      <DialogPrimitive.Content
        className={cn(
          "fixed inset-y-0 z-50 flex flex-col shadow-dialog pointer-events-auto",
          "data-[state=open]:animate-in data-[state=closed]:animate-out duration-200 ease-out",
          side === "left"
            ? "left-0 w-72 bg-paper-2 p-4 data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left"
            : "right-0 w-full max-w-md overflow-hidden bg-paper p-5 sm:p-6 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close className="absolute top-2 right-2 inline-flex size-10 items-center justify-center rounded-md bg-paper-2 text-ink-soft hover:bg-line hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
          <X className="size-4" />
          <span className="sr-only">{t("common.close")}</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function SheetHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mb-5 space-y-1 pr-6", className)} {...props} />;
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  const inline = useContext(InlineSheetContext);
  if (inline) {
    return <h2 className={cn("text-base font-medium text-ink", className)} {...props} />;
  }
  return (
    <DialogPrimitive.Title className={cn("text-base font-medium text-ink", className)} {...props} />
  );
}

export function SheetDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  const inline = useContext(InlineSheetContext);
  if (inline) {
    return (
      <p className={cn("text-sm leading-relaxed text-stone", className)} {...props} />
    );
  }
  return (
    <DialogPrimitive.Description
      className={cn("text-sm leading-relaxed text-stone", className)}
      {...props}
    />
  );
}

export function SheetBody({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("-mx-5 min-h-0 flex-1 overflow-y-auto px-5 pb-4 sm:-mx-6 sm:px-6", className)}
      {...props}
    />
  );
}

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "-mx-5 mt-1 shrink-0 border-t border-line bg-paper px-5 pt-4 sm:-mx-6 sm:px-6",
        className,
      )}
      {...props}
    />
  );
}
