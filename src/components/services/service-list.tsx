"use client";

import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { formatBps } from "@/lib/umbra/format";
import type { Mapping } from "@/lib/umbra/types";
import { serviceState, targetAddress } from "@/lib/umbra/service";
import { cn } from "@/lib/utils";

export function ServiceList({
  mappings,
  selectedId,
  onSelect,
  renderMenu,
}: {
  mappings: Mapping[];
  selectedId?: string;
  onSelect: (id: string) => void;
  renderMenu: (mapping: Mapping) => ReactNode;
}) {
  const { t } = useI18n();
  return (
    <ul className="service-directory" aria-label={t("services.list")}>
      {mappings.map((m) => {
        const state = serviceState(m);
        const action =
          state.kind === "attention"
            ? t("services.diagnose")
            : state.kind === "pending"
              ? t("services.progress")
              : state.kind === "disabled"
                ? t("services.view")
                : t("services.connect");
        const portLine =
          m.mode === "visitor"
            ? t("services.visitorAccess")
            : t("services.publicPort", { port: m.entryPort ?? t("services.publicNone") });
        const modeLabel = t(`mode.${m.mode}.label`);
        const liveRate = (m.bpsIn ?? 0) + (m.bpsOut ?? 0);
        const activeCount = m.proto === "udp" ? (m.udpActive ?? m.activeConns) : m.activeConns;
        const hasActivity = liveRate > 0 || activeCount > 0;
        return (
          <li
            key={m.id}
            className={cn("service-directory-row", selectedId === m.id && "is-selected")}
          >
            <button
              className="service-directory-select"
              onClick={() => onSelect(m.id)}
              aria-pressed={selectedId === m.id}
              aria-label={`${m.name} · ${modeLabel} · ${m.nodeName} · ${action}`}
            >
              <span className="service-directory-name">
                <strong>{m.name}</strong>
                <span className="service-mode-badge">{modeLabel}</span>
                <small>
                  {m.nodeName} · {m.proto.toUpperCase()}
                </small>
              </span>
              <span className="service-directory-target">
                <code>{portLine}</code>
                <code title={targetAddress(m.localHost, m.localPort)}>
                  {t("services.target", { addr: targetAddress(m.localHost, m.localPort) })}
                </code>
              </span>
              <span className="service-directory-state" title={`${state.detail} ${state.next}`}>
                <span className="inline-flex items-center gap-1.5">
                  <i className={`endpoint-dot tone-${state.tone}`} />
                  {state.label}
                </span>
                {hasActivity ? (
                  <small className="font-mono text-[11px] tabular-nums text-stone">
                    {liveRate > 0
                      ? formatBps(liveRate)
                      : m.proto === "udp"
                        ? t("traffic.sessions", { n: activeCount })
                        : t("traffic.conns", { n: activeCount })}
                  </small>
                ) : null}
              </span>
              <span className="service-directory-action">
                {action}
                <ArrowUpRight className="size-3.5" />
              </span>
            </button>
            {renderMenu(m)}
          </li>
        );
      })}
    </ul>
  );
}
