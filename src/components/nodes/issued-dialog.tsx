"use client";

import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { caDownloadURL, getDiagnostics, listNodes } from "@/lib/umbra/api";
import { describeDiagEvent } from "@/lib/umbra/diag";
import { formatRelative } from "@/lib/umbra/format";
import {
  DEFAULT_BIN_BASE_URL,
  nodeDoctorCmd,
  nodeEnrollDockerCmd,
  nodeEnrollServiceCmd,
  nodeEnrollUserCmd,
  withBinaryAutoDownload,
  type Arch,
  type Platform,
} from "@/lib/umbra/units";

export type Issued = {
  id: string;
  token: string;
  os: Platform;
  arch: Arch;
  installCmd?: string;
  userCmd?: string;
  dockerCmd?: string;
  listen?: string;
  caPem?: string;
  binUrl?: string;
  hideNodeToken?: boolean;
  note?: string;
  expiresAt?: string;
  neverExpire?: boolean;
  name?: string;
};

export function IssuedDialog({ issued, onClose }: { issued: Issued | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog open={issued !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{issued?.name ? issued.name : t("nodes.issuedTitle")}</DialogTitle>
          <DialogDescription>
            {t("nodes.issuedInList")} {t("nodes.issuedBody")}
            {issued?.listen?.startsWith("127.0.0.1") ? t("nodes.issuedLoopback") : ""}
            {issued?.note ? ` ${issued.note}` : ""}
            {issued?.neverExpire ? t("nodes.issuedNever") : ""}
          </DialogDescription>
        </DialogHeader>
        {issued ? <IssuedBody key={issued.token} issued={issued} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

type EnrollKind = "docker" | "user" | "bin";

function defaultEnrollKind(os: Platform): EnrollKind {
  return os === "darwin" || os === "windows" ? "user" : "docker";
}

function IssuedBody({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const { t } = useI18n();
  const liveNodes = useQuery({ queryKey: ["umbra", "nodes"], queryFn: listNodes });
  const online = liveNodes.data?.find((node) => node.id === issued.id)?.status === "online";
  const [kind, setKind] = useState<EnrollKind>(defaultEnrollKind(issued.os));
  const [autoDownload, setAutoDownload] = useState(true);
  const [mirrorUrl, setMirrorUrl] = useState(issued.binUrl ?? "");
  const [openedAt] = useState(() => Date.now() - 120_000);
  const [fetchedPem, setFetchedPem] = useState(issued.caPem ?? "");
  const diag = useQuery({
    queryKey: ["umbra", "diagnostics", issued.id],
    queryFn: () => getDiagnostics({ data: { nodeId: issued.id, limit: 6 } }),
    enabled: !online,
    refetchInterval: 3000,
  });
  useEffect(() => {
    if (issued.caPem) return;
    const ac = new AbortController();
    fetch(caDownloadURL(), { credentials: "include", signal: ac.signal })
      .then((r) => (r.ok ? r.text() : ""))
      .then((pem) => {
        if (pem.includes("BEGIN CERTIFICATE")) setFetchedPem(pem);
      })
      .catch(() => undefined);
    return () => ac.abort();
  }, [issued.caPem]);

  const server = issued.listen?.trim() || t("nodes.fallbackServer");
  const pem = (issued.caPem || fetchedPem).trim();
  const dockerCmd =
    issued.dockerCmd && (issued.dockerCmd.includes("BEGIN CERTIFICATE") || !pem)
      ? issued.dockerCmd
      : nodeEnrollDockerCmd(issued.id, issued.token, server, pem || undefined, issued.hideNodeToken);
  const servicePlatform = issued.os === "docker" ? "linux" : issued.os;
  const baseUserCmd =
    issued.userCmd && (issued.userCmd.includes("BEGIN CERTIFICATE") || !pem)
      ? issued.userCmd
      : nodeEnrollUserCmd(
          servicePlatform,
          issued.arch,
          issued.id,
          issued.token,
          server,
          pem || undefined,
          issued.hideNodeToken,
        );
  const baseBinCmd = nodeEnrollServiceCmd(
    servicePlatform,
    issued.arch,
    issued.id,
    issued.token,
    server,
    pem || undefined,
    issued.hideNodeToken,
  );
  const dlBase = mirrorUrl.trim() || issued.binUrl?.trim() || DEFAULT_BIN_BASE_URL;
  const userCmd = autoDownload
    ? withBinaryAutoDownload(baseUserCmd, servicePlatform, issued.arch, "umbra-node", dlBase)
    : baseUserCmd;
  const binCmd = autoDownload
    ? withBinaryAutoDownload(baseBinCmd, servicePlatform, issued.arch, "umbra-node", dlBase)
    : baseBinCmd;
  const cmd = (kind === "docker" ? dockerCmd : kind === "user" ? userCmd : binCmd).trim();
  const hasCA = cmd.includes("BEGIN CERTIFICATE");
  const recentDiag = (diag.data?.events ?? []).find((ev) => {
    const ts = Date.parse(ev.time);
    return Number.isFinite(ts) && ts >= openedAt;
  });
  const recentSummary = recentDiag ? describeDiagEvent(recentDiag) : null;
  const doctorCommand =
    kind !== "docker" ? nodeDoctorCmd(kind, servicePlatform, issued.id) : null;

  return (
    <>
      <div role="status" className="mb-3 rounded-lg border border-line bg-paper-2 p-4">
        <p className="text-sm font-medium">{t("nodes.issuedInList")}</p>
        <p className="mt-1 text-xs text-stone">{t("nodes.issuedBody")}</p>
        <p className="mt-3 text-sm font-medium">
          {online ? t("nodes.onlineReady") : t("nodes.waitingOnline")}
        </p>
        <p className="mt-1 text-xs text-stone">
          {online ? t("nodes.onlineReadyHint") : t("nodes.waitingOnlineHint")}
        </p>
        {!online && recentDiag && recentSummary ? (
          <div className="mt-3 rounded-md border border-rose/30 bg-rose/5 p-3 text-xs">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium text-ink">
                  {t("nodes.diagRecentFail")}：{recentSummary.title}
                </p>
                <p className="text-ink-soft">{recentSummary.hint}</p>
                <p className="font-mono text-[11px] text-stone">
                  {t("nodes.diagFromIp", { ip: recentDiag.ip })} · {formatRelative(recentDiag.time)}
                  {recentDiag.detail ? ` · ${recentDiag.detail}` : ""}
                </p>
              </div>
            </div>
          </div>
        ) : null}
        {online ? (
          <Button asChild className="mt-3">
            <Link
              to="/nodes/$nodeId"
              params={{ nodeId: issued.id }}
              search={{ create: true }}
              onClick={onClose}
            >
              {t("nodes.addServiceFor")}
            </Link>
          </Button>
        ) : null}
      </div>
      <div
        role="tablist"
        aria-label={t("nodes.installKind")}
        className="mt-1 grid grid-cols-1 gap-0.5 rounded-md bg-paper-2 p-0.5 shadow-border sm:grid-cols-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={kind === "docker"}
          className={`h-9 rounded-sm px-2.5 text-sm font-medium whitespace-nowrap ${
            kind === "docker" ? "bg-paper text-ink shadow-xs" : "text-stone hover:text-ink"
          }`}
          onClick={() => setKind("docker")}
        >
          {t("nodes.docker")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === "user"}
          className={`h-9 rounded-sm px-2.5 text-sm font-medium whitespace-nowrap ${
            kind === "user" ? "bg-paper text-ink shadow-xs" : "text-stone hover:text-ink"
          }`}
          onClick={() => setKind("user")}
        >
          {t("nodes.userMode")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === "bin"}
          className={`h-9 rounded-sm px-2.5 text-sm font-medium whitespace-nowrap ${
            kind === "bin" ? "bg-paper text-ink shadow-xs" : "text-stone hover:text-ink"
          }`}
          onClick={() => setKind("bin")}
        >
          {t("nodes.binary")}
        </button>
      </div>
      <div className="mt-3 rounded-md bg-paper-2 p-4 shadow-border">
        <p className="text-sm font-medium text-ink">
          {kind === "docker"
            ? t("nodes.dockerReady")
            : kind === "user"
              ? t("nodes.userReady")
              : t("nodes.binaryReady")}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-stone">
          {hasCA
            ? kind === "docker"
              ? t("nodes.dockerHasCa")
              : kind === "user"
                ? t("nodes.userHasCa")
                : t("nodes.binaryHasCa")
            : t("nodes.missingCa")}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-stone">{t("nodes.instanceNote")}</p>
        {kind !== "docker" ? (
          <div className="mt-3 space-y-2 rounded-md border border-line/70 bg-paper p-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5 size-3.5 accent-pine"
                checked={autoDownload}
                onChange={(e) => setAutoDownload(e.target.checked)}
              />
              <span className="space-y-0.5">
                <span className="block font-medium text-ink">{t("nodes.autoDownload")}</span>
                <span className="block text-stone">{t("nodes.autoDownloadHint")}</span>
              </span>
            </label>
            {autoDownload ? (
              <details className="text-xs text-stone">
                <summary className="cursor-pointer py-1">{t("nodes.mirrorUrl")}</summary>
                <Input
                  value={mirrorUrl}
                  onChange={(e) => setMirrorUrl(e.target.value)}
                  placeholder={t("nodes.mirrorUrlPh")}
                  className="mt-1.5 h-8 font-mono text-xs"
                />
              </details>
            ) : null}
          </div>
        ) : null}
        <Button
          type="button"
          className="mt-3"
          onClick={() => {
            void navigator.clipboard.writeText(cmd);
            toast.success(t("nodes.cmdCopied"));
          }}
        >
          {t("nodes.copyCmd")}
        </Button>
      </div>

      <details className="mt-3 rounded-md bg-paper-2 shadow-border">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">
          {t("nodes.viewCmd")}
        </summary>
        <pre className="max-h-64 overflow-y-auto border-t border-line whitespace-pre-wrap break-all p-3 font-mono text-xs leading-relaxed text-ink">
          {cmd}
        </pre>
      </details>

      {doctorCommand ? (
        <details className="mt-2 rounded-md bg-paper-2 shadow-border">
          <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-stone hover:text-ink">
            {t("nodes.diagDoctorTitle")}
          </summary>
          <div className="space-y-2 border-t border-line p-3 text-xs">
            <p className="text-stone">{t("nodes.diagDoctorHint")}</p>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded bg-paper p-2 font-mono text-[11px] text-ink">
              {doctorCommand}
            </pre>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(doctorCommand);
                toast.success(t("nodes.doctorCopied"));
              }}
            >
              {t("nodes.copyDoctor")}
            </Button>
          </div>
        </details>
      ) : null}

      <p className="mt-2 text-xs leading-relaxed text-stone">
        {kind === "docker"
          ? t("nodes.dockerNote")
          : kind === "user"
            ? issued.os === "windows"
              ? t("nodes.userWindowsNote")
              : t("nodes.userUnixNote")
            : issued.os === "windows"
              ? t("nodes.windowsNote")
              : t("nodes.unixNote")}
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {!hasCA ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => window.open(caDownloadURL(), "_blank", "noopener")}
          >
            {t("nodes.downloadGateCa")}
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </>
  );
}
