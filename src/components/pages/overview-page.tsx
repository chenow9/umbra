"use client";

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowRight, ArrowUpRight, Layers, Radio } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { getOverview, listMappings } from "@/lib/umbra/api";
import { formatBps, formatRelative } from "@/lib/umbra/format";
import { actionLabel, auditActorLabel, auditTargetLabel } from "@/lib/umbra/labels";
import { serviceState, serviceSummary } from "@/lib/umbra/service";

export function OverviewPage() {
  const { t } = useI18n();
  const overview = useQuery({ queryKey: ["umbra", "overview"], queryFn: getOverview });
  const mappings = useQuery({ queryKey: ["umbra", "mappings"], queryFn: listMappings });
  const o = overview.data;
  const allMappings = mappings.data ?? [];
  const summary = serviceSummary(allMappings);
  const labels = actionLabel();
  const recent = (o?.recentAudit ?? []).slice(0, 5);
  const attentionItems = allMappings
    .filter((m) => serviceState(m).kind === "attention")
    .slice(0, 4);
  const attention = summary.attention;
  const loading = overview.isPending || mappings.isPending;

  let cta: { to: "/nodes" | "/mappings"; label: string } | null = null;
  if (o && o.nodesTotal === 0) cta = { to: "/nodes", label: t("nodes.enroll") };
  else if (o && o.mappingsTotal === 0) cta = { to: "/mappings", label: t("services.add") };
  else if (attention > 0) cta = { to: "/mappings", label: t("overview.reviewAttention") };

  return (
    <AppShell title={t("overview.title")} description={t("overview.description")}>
      {loading ? (
        <div role="status" aria-busy="true" className="flex flex-col gap-6">
          <span className="sr-only">{t("overview.loading")}</span>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-xl bg-card px-4 py-3.5 shadow-card">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="mt-2.5 h-6 w-28" />
                <Skeleton className="mt-2 h-3 w-20" />
              </div>
            ))}
          </div>
          <div className="rounded-xl bg-card p-5 shadow-card">
            <Skeleton className="mb-4 h-4 w-24" />
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          </div>
        </div>
      ) : overview.isError ? (
        <div role="alert" className="rounded-xl border border-rose/25 bg-card p-4 text-sm">
          <p>{t("overview.loadError")}</p>
          <Button variant="outline" className="mt-3" onClick={() => void overview.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <section
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            aria-label={t("overview.summary")}
          >
            <Glance
              href="/nodes"
              label={t("overview.nodes")}
              value={t("overview.nodesValue", {
                online: o?.nodesOnline ?? 0,
                total: o?.nodesTotal ?? 0,
              })}
              hint={
                o && o.nodesTotal > 0
                  ? o.nodesOnline === o.nodesTotal
                    ? t("status.online")
                    : t("overview.nodesOffline", { n: Math.max(0, o.nodesTotal - o.nodesOnline) })
                  : undefined
              }
            />
            <Glance
              href="/mappings"
              label={t("overview.services")}
              value={String(o?.mappingsTotal ?? 0)}
              hint={
                summary.pending > 0
                  ? t("overview.pendingCount", { n: summary.pending })
                  : summary.disabled > 0
                    ? t("overview.disabledCount", { n: summary.disabled })
                    : undefined
              }
            />
            <Glance
              href="/mappings"
              search={attention > 0 ? { view: "attention" } : undefined}
              label={t("overview.attention")}
              value={String(attention)}
              warn={attention > 0}
              hint={attention > 0 ? t("overview.reviewAttention") : t("overview.allClear")}
            />
            <Glance
              href="/traffic"
              label={t("overview.throughput")}
              value={formatBps((o?.bpsIn ?? 0) + (o?.bpsOut ?? 0))}
              hint={`↓ ${formatBps(o?.bpsIn ?? 0)} · ↑ ${formatBps(o?.bpsOut ?? 0)}`}
            />
          </section>
          {cta && attention === 0 ? (
            <EmptyState
              icon={o?.nodesTotal === 0 ? Radio : Layers}
              title={o?.nodesTotal === 0 ? t("nodes.emptyReason") : t("services.emptyFirst")}
              action={
                <Button asChild>
                  <Link to={cta.to}>
                    {cta.label} <ArrowRight className="size-4" />
                  </Link>
                </Button>
              }
            />
          ) : null}
          {attentionItems.length > 0 ? (
            <section className="rounded-xl bg-card p-5 shadow-card">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-medium">
                  <Activity className="size-4 text-rose" />
                  {t("overview.attentionHint", { n: attention })}
                </h2>
                <Link
                  to="/mappings"
                  search={{ view: "attention" }}
                  className="text-xs text-pine hover:underline"
                >
                  {t("overview.reviewAttention")} →
                </Link>
              </div>
              <ul className="divide-y divide-line">
                {attentionItems.map((m) => {
                  const st = serviceState(m);
                  return (
                    <li key={m.id}>
                      <Link
                        to="/nodes/$nodeId"
                        params={{ nodeId: m.nodeId }}
                        search={{ service: m.id }}
                        className="-mx-2 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 text-sm transition-colors hover:bg-paper-2"
                      >
                        <span className="min-w-0">
                          <span className="font-medium text-ink">{m.name}</span>
                          <span className="text-ink-soft"> · {m.nodeName}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-xs text-rose">
                          <i className={`endpoint-dot tone-${st.tone}`} />
                          {st.label}
                          <ArrowUpRight className="size-3.5 opacity-70" />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <section className="rounded-xl bg-card p-5 shadow-card">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium">{t("overview.recent")}</h2>
              <Link to="/audit" className="text-xs text-pine hover:underline">
                {t("overview.allAudit")} →
              </Link>
            </div>
            {recent.length === 0 ? (
              <p className="text-sm text-stone">{t("audit.empty")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {recent.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm"
                  >
                    <span>
                      <span className="font-medium">{labels[item.action] ?? item.action}</span>
                      <span className="text-ink-soft"> · {auditTargetLabel(item)}</span>
                    </span>
                    <span className="font-mono text-xs text-stone">
                      {formatRelative(item.ts)} · {auditActorLabel(item.actor)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}

function Glance({
  href,
  search,
  label,
  value,
  hint,
  warn,
}: {
  href: "/nodes" | "/mappings" | "/traffic";
  search?: Record<string, string>;
  label: string;
  value: string;
  hint?: string;
  warn?: boolean;
}) {
  return (
    <Link
      to={href}
      search={search}
      className="group rounded-xl bg-card px-4 py-3.5 shadow-card transition-colors hover:bg-paper-2"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-stone">{label}</p>
        <ArrowUpRight className="size-3.5 text-stone opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <p className={`mt-1.5 font-mono text-lg font-medium tabular-nums ${warn ? "text-rose" : ""}`}>
        {value}
      </p>
      {hint ? <p className="mt-1 truncate text-[11px] text-stone">{hint}</p> : null}
    </Link>
  );
}
