"use client";

import { formatBps, formatBytes } from "@/lib/umbra/format";
import { seriesToRate, trafficRangeMs, type TrafficRange } from "@/lib/umbra/live";
import type { TrafficPoint } from "@/lib/umbra/types";
import { useTheme } from "@/components/app-providers";
import { EmptyState } from "@/components/empty-state";
import { dateLocale, useI18n } from "@/lib/i18n";
import { Activity } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as echarts from "echarts/core";
import { LineChart } from "echarts/charts";
import { AxisPointerComponent, GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { LineSeriesOption } from "echarts/charts";
import type {
  AxisPointerComponentOption,
  GridComponentOption,
  TooltipComponentOption,
} from "echarts/components";
import type { ComposeOption } from "echarts/core";

type ECOption = ComposeOption<
  LineSeriesOption | GridComponentOption | TooltipComponentOption | AxisPointerComponentOption
>;

echarts.use([LineChart, GridComponent, TooltipComponent, AxisPointerComponent, CanvasRenderer]);

function cssVar(name: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}

function formatX(t: number, span: number, locale: string): string {
  const d = new Date(t);
  if (span > 36 * 3600 * 1000) {
    return d.toLocaleString(locale, { month: "numeric", day: "numeric" });
  }
  if (span < 4 * 60 * 1000) {
    return d.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  }
  return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatTooltipTime(t: number, span: number, locale: string): string {
  const d = new Date(t);
  if (span > 36 * 3600 * 1000) {
    return d.toLocaleString(locale, {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return formatX(t, span, locale);
}

function toPairs(data: TrafficPoint[], kind: "rate" | "bytes"): [number, number][][] {
  const src =
    kind === "rate"
      ? seriesToRate(data).map((p) => ({ t: Date.parse(p.ts), inn: p.bpsIn, out: p.bpsOut }))
      : data.map((p) => ({ t: Date.parse(p.ts), inn: p.bytesIn, out: p.bytesOut }));
  const inn: [number, number][] = [];
  const out: [number, number][] = [];
  for (const p of src) {
    if (!Number.isFinite(p.t)) continue;
    inn.push([p.t, p.inn]);
    out.push([p.t, p.out]);
  }
  return [inn, out];
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function RateChart({
  data,
  emptyAction,
  kind,
  range = "24h",
  loading = false,
  updating = false,
  error = false,
}: {
  data: TrafficPoint[];
  emptyAction?: ReactNode;
  kind: "rate" | "bytes";
  range?: TrafficRange;
  loading?: boolean;
  updating?: boolean;
  error?: boolean;
}) {
  useTheme();
  const { t, locale } = useI18n();
  const dl = dateLocale(locale);
  const chartIn = cssVar("--chart-in", "#2563eb");
  const chartOut = cssVar("--chart-out", "#0d9488");
  const stone = cssVar("--stone", "#5c687c");
  const card = cssVar("--card", "#ffffff");
  const line = cssVar("--line", "#e2e8f0");
  const ink = cssVar("--ink", "#0f172a");
  const formatTick = kind === "rate" ? formatBps : formatBytes;
  const reduced = usePrefersReducedMotion();
  const [inn, out] = useMemo(() => toPairs(data, kind), [data, kind]);
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const hasSignal = inn.some(([, value]) => value > 0) || out.some(([, value]) => value > 0);
  const waitingRate = kind === "rate" && data.length > 0 && inn.length === 0;
  const showChart = hasSignal && !waitingRate;

  const option = useMemo<ECOption>(() => {
    const span = trafficRangeMs(range);
    const last = inn[inn.length - 1]?.[0] ?? Date.now();
    const xMax = Math.max(Date.now(), last);
    const xMin = xMax - span;
    return {
      useUTC: false,
      animation: !reduced,
      animationDuration: 0,
      animationDurationUpdate: reduced ? 0 : 200,
      grid: { top: 12, right: 12, left: 4, bottom: 4, containLabel: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: line, width: 1 } },
        backgroundColor: card,
        borderColor: line,
        borderWidth: 1,
        textStyle: { color: ink, fontSize: 12 },
        extraCssText: "border-radius:10px;",
        formatter: (params) => {
          const items = (Array.isArray(params) ? params : [params]) as {
            seriesName?: string;
            value?: [number, number];
            marker?: string;
          }[];
          const t = items[0]?.value?.[0];
          if (t == null || Number.isNaN(Number(t))) return "";
          const rows = [`<div>${formatTooltipTime(Number(t), span, dl)}</div>`];
          for (const it of items) {
            rows.push(
              `<div>${it.marker ?? ""}${it.seriesName ?? ""} ${formatTick(Number(it.value?.[1] ?? 0))}</div>`,
            );
          }
          return rows.join("");
        },
      },
      xAxis: {
        type: "time",
        min: xMin,
        max: xMax,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: stone,
          fontSize: 11,
          hideOverlap: true,
          formatter: (v) => formatX(Number(v), span, dl),
        },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: (extent) => (extent.max > 0 ? extent.max * 1.08 : 1),
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: {
          show: true,
          lineStyle: { color: line, type: "dashed", opacity: 0.7 },
        },
        axisLabel: {
          color: stone,
          fontSize: 11,
          formatter: (v) => formatTick(Number(v)).replace(/\s/g, ""),
        },
      },
      series: [
        {
          name: t("chart.out"),
          type: "line",
          showSymbol: false,
          sampling: "lttb",
          lineStyle: { width: 2, color: chartOut, cap: "round", join: "round" },
          itemStyle: { color: chartOut },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: chartOut },
              { offset: 1, color: "transparent" },
            ]),
            opacity: 0.16,
          },
          data: out,
          z: 1,
        },
        {
          name: t("chart.in"),
          type: "line",
          showSymbol: false,
          sampling: "lttb",
          lineStyle: { width: 2.25, color: chartIn, cap: "round", join: "round" },
          itemStyle: { color: chartIn },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: chartIn },
              { offset: 1, color: "transparent" },
            ]),
            opacity: 0.14,
          },
          data: inn,
          z: 2,
        },
      ],
    };
  }, [card, chartIn, chartOut, dl, formatTick, inn, ink, line, out, range, reduced, stone, t]);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const chart = echarts.init(el);
    chartRef.current = chart;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    // Keep the previous chart and axis together while the next range is loading.
    if (!updating) chartRef.current?.setOption(option, { notMerge: true });
  }, [option, updating]);

  return (
    <div aria-busy={loading || updating}>
      <div className="mb-2 flex h-5 items-center justify-end gap-3">
        {showChart && !loading && !error ? (
          <>
            <Swatch color="var(--chart-in)" label={t("chart.in")} />
            <Swatch color="var(--chart-out)" label={t("chart.out")} />
          </>
        ) : null}
      </div>
      <div className="relative h-52 w-full">
        <div
          ref={elRef}
          className="absolute inset-0"
          style={{ visibility: showChart && !loading && !error ? "visible" : "hidden" }}
          role="img"
          aria-label={kind === "rate" ? t("traffic.rate") : t("chart.bytesAria")}
        />
        {!showChart || loading || error ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-sm text-stone">
            {error ? (
              t("traffic.trafficFail")
            ) : loading ? (
              t("chart.loading")
            ) : waitingRate && hasSignal ? (
              t("chart.waitSample")
            ) : (
              <EmptyState icon={Activity} title={t("chart.empty")} action={emptyAction} compact />
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
