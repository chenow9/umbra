import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-paper-2", className)} />;
}

export function DirectorySkeleton({
  rows = 5,
  label,
}: {
  rows?: number;
  label: string;
}) {
  return (
    <div role="status" aria-busy="true" className="overflow-hidden rounded-xl bg-card shadow-card">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center justify-between gap-4 border-b border-line px-5 py-4 last:border-0"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-36 max-w-[60%]" />
            <Skeleton className="h-3 w-52 max-w-[80%]" />
          </div>
          <Skeleton className="hidden h-4 w-24 sm:block" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}
