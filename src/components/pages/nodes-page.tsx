"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Radio, Tag, X } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionMenu } from "@/components/ui/menu";
import { SearchInput } from "@/components/ui/search-input";
import { DirectorySkeleton } from "@/components/ui/skeleton";
import { IssuedDialog, type Issued } from "@/components/nodes/issued-dialog";
import { ConfigTransfer } from "@/components/config-transfer";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CheckField, TextAreaField, TextField, SelectField } from "@/components/field";
import { useDebouncedValue } from "@/lib/use-debounce";
import { statusText, useI18n } from "@/lib/i18n";
import {
  caDownloadURL,
  createNode,
  deleteNode,
  disconnectNode,
  getDiagnostics,
  queryNodes,
  listNodes,
  listMappings,
  rotateNodeToken,
  revokeNode,
  updateNode,
} from "@/lib/umbra/api";
import { describeDiagEvent } from "@/lib/umbra/diag";
import { emptyPage, nodeFacets, PAGE_SIZE, type NodeFacets } from "@/lib/umbra/page";
import { serviceSummary } from "@/lib/umbra/service";
import { validNodeName } from "@/lib/umbra/validate";
import { cn } from "@/lib/utils";
import { Pager } from "@/components/ui/pager";
import { formatBytes, formatBps, formatRelative } from "@/lib/umbra/format";
import type { Node } from "@/lib/umbra/types";
import {
  ARCHS,
  PLATFORMS,
  nodeDoctorCmd,
  nodeUninstallCmd,
  platformLabel,
  type Arch,
  type Platform,
} from "@/lib/umbra/units";

type Editor = { mode: "create" } | { mode: "edit"; node: Node };
type TransferMode = "export" | "import" | null;

export function NodesPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const search = useSearch({ from: "/nodes" });
  const navigate = useNavigate({ from: "/nodes" });
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 220);
  const effectiveQ = q.trim() === "" ? "" : debouncedQ.trim();
  const [status, setStatus] = useState("all");
  const [tag, setTag] = useState("");
  const [page, setPage] = useState(1);
  const query = {
    q: effectiveQ || undefined,
    status: status === "all" ? undefined : status,
    tag: tag || undefined,
    page,
    size: PAGE_SIZE,
  };
  const nodes = useQuery({
    queryKey: ["umbra", "nodes", "page", query],
    queryFn: () => queryNodes(query),
    placeholderData: keepPreviousData,
  });
  const catalog = useQuery({ queryKey: ["umbra", "nodes"], queryFn: listNodes });
  const services = useQuery({ queryKey: ["umbra", "mappings"], queryFn: listMappings });
  const facets = nodeFacets(catalog.data ?? [], { q, status, tag: tag || undefined });
  const allFleetTags = facets.tags.map((item) => item.value);
  const [editor, setEditor] = useState<Editor | null>(null);
  useEffect(() => {
    if (!search.edit || !catalog.data) return;
    const node = catalog.data.find((item) => item.id === search.edit);
    if (node) setEditor({ mode: "edit", node });
    else toast.error(t("nodes.missing"));
    void navigate({ search: {}, replace: true });
  }, [search.edit, catalog.data, navigate, t]);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Node | null>(null);
  const [pendingRotate, setPendingRotate] = useState<Node | null>(null);
  const [transfer, setTransfer] = useState<TransferMode>(null);
  const [exportNodeId, setExportNodeId] = useState<string | undefined>();
  const pageData = nodes.data ?? emptyPage<Node>(page);
  const list = pageData.items;
  const empty =
    !nodes.isPending && !nodes.isError && pageData.total === 0 && !q && status === "all" && !tag;
  useEffect(() => {
    setPage(1);
  }, [q, status, tag]);
  useEffect(() => {
    if (!nodes.data) return;
    const pages = Math.max(1, Math.ceil(nodes.data.total / nodes.data.size) || 1);
    if (page > pages) setPage(pages);
  }, [nodes.data, page]);

  const remove = useMutation({
    mutationFn: (node: Node) => deleteNode({ data: { id: node.id, force: node.mappingCount > 0 } }),
    onSuccess: () => {
      toast.message(t("nodes.deleted"));
      setPendingDelete(null);
      void qc.invalidateQueries({ queryKey: ["umbra"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const rotate = useMutation({
    mutationFn: (node: Node) => rotateNodeToken({ data: { id: node.id } }),
    onSuccess: (r, node) => {
      toast.success(t("nodes.rotated", { sec: r.graceSec }));
      setPendingRotate(null);
      setIssued({
        id: node.id,
        token: r.token,
        os: (node.os as Platform) || "linux",
        arch: (node.arch as Arch) || "amd64",
        installCmd: r.installCmd,
        userCmd: r.userCmd,
        dockerCmd: r.dockerCmd,
        listen: r.listen,
        caPem: r.caPem,
        binUrl: r.binUrl,
        hideNodeToken: r.hideNodeToken,
        note: t("nodes.rotatedNote", { sec: r.graceSec }),
        expiresAt: r.expiresAt,
        neverExpire: r.neverExpire,
      });
      void qc.invalidateQueries({ queryKey: ["umbra"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <AppShell
      description={t("nodes.description")}
      showTelemetry={false}
      title={t("nodes.title")}
      action={
        empty ? null : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setTransfer("import")}>
              {t("transfer.import")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExportNodeId(undefined);
                setTransfer("export");
              }}
            >
              {t("transfer.export")}
            </Button>
            <Button type="button" onClick={() => setEditor({ mode: "create" })}>
              {t("nodes.enroll")}
            </Button>
          </div>
        )
      }
    >
      {nodes.isError ? (
        <div role="alert" className="mb-5 rounded-xl border border-rose/25 p-4 text-sm">
          <p>{t("nodes.loadError", { message: nodes.error.message })}</p>
          <Button variant="outline" className="mt-3" onClick={() => void nodes.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}
      {nodes.isPending ? (
        <DirectorySkeleton rows={5} label={t("nodes.loading")} />
      ) : empty ? (
        <EmptyNodes
          onCreate={() => setEditor({ mode: "create" })}
          onImport={() => setTransfer("import")}
        />
      ) : nodes.isError && !nodes.data ? null : (
        <>
          <NodeFleetBar
            q={q}
            onQuery={setQ}
            status={status}
            onStatus={setStatus}
            tag={tag}
            onTag={setTag}
            facets={facets}
            loading={catalog.isPending}
          />

          {pageData.total === 0 ? (
            <EmptyState
              icon={Radio}
              title={t("nodes.emptyMatch")}
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQ("");
                    setStatus("all");
                    setTag("");
                  }}
                >
                  {t("nodes.clear")}
                </Button>
              }
            />
          ) : (
            <>
              <div className="node-directory" role="list" aria-label={t("nodes.list")}>
                {list.map((node) => (
                  <NodeCard
                    key={node.id}
                    node={node}
                    attention={
                      services.data
                        ? serviceSummary(services.data.filter((m) => m.nodeId === node.id))
                            .attention
                        : undefined
                    }
                    onEdit={() => setEditor({ mode: "edit", node })}
                    onDelete={() => setPendingDelete(node)}
                    onRotate={() => setPendingRotate(node)}
                    onExport={() => {
                      setExportNodeId(node.id);
                      setTransfer("export");
                    }}
                  />
                ))}
              </div>
              <Pager
                page={pageData.page}
                size={pageData.size}
                total={pageData.total}
                onPage={setPage}
              />
            </>
          )}
        </>
      )}

      <Sheet open={editor !== null} onOpenChange={(v) => !v && setEditor(null)}>
        <SheetContent side="right">
          {editor?.mode === "edit" ? (
            <EditNodeForm
              key={editor.node.id}
              node={editor.node}
              suggestions={allFleetTags}
              onDone={() => {
                setEditor(null);
                void qc.invalidateQueries({ queryKey: ["umbra"] });
              }}
            />
          ) : editor?.mode === "create" ? (
            <CreateNodeForm
              suggestions={allFleetTags}
              onIssued={(v) => {
                setEditor(null);
                setIssued(v);
                void qc.invalidateQueries({ queryKey: ["umbra"] });
              }}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <ConfigTransfer
        mode={transfer}
        nodes={catalog.data ?? []}
        mappings={services.data ?? []}
        preselectNodeId={exportNodeId}
        onClose={() => {
          setTransfer(null);
          setExportNodeId(undefined);
        }}
        onApplied={() => void qc.invalidateQueries({ queryKey: ["umbra"] })}
      />
      <IssuedDialog issued={issued} onClose={() => setIssued(null)} />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.mappingCount ? t("nodes.deleteWithServices") : t("nodes.deleteTitle")}
        description={
          pendingDelete?.mappingCount
            ? t("nodes.deleteWithServicesBody", {
                name: pendingDelete.name,
                count: pendingDelete.mappingCount,
              })
            : t("nodes.deleteBody", { name: pendingDelete?.name ?? "" })
        }
        confirmLabel={t("common.delete")}
        danger
        pending={remove.isPending}
        onOpenChange={(v) => !v && setPendingDelete(null)}
        onConfirm={() => pendingDelete && remove.mutate(pendingDelete)}
      />

      <ConfirmDialog
        open={pendingRotate !== null}
        title={t("nodes.rotateTitle")}
        description={t("nodes.rotateBody")}
        confirmLabel={t("nodes.rotateConfirm")}
        pending={rotate.isPending}
        onOpenChange={(v) => !v && !rotate.isPending && setPendingRotate(null)}
        onConfirm={() => pendingRotate && rotate.mutate(pendingRotate)}
      />
    </AppShell>
  );
}

function NodeFleetBar({
  q,
  onQuery,
  status,
  onStatus,
  tag,
  onTag,
  facets,
  loading,
}: {
  q: string;
  onQuery: (value: string) => void;
  status: string;
  onStatus: (value: string) => void;
  tag: string;
  onTag: (value: string) => void;
  facets: NodeFacets;
  loading: boolean;
}) {
  const { t } = useI18n();
  const filtered = status !== "all" || q.trim() !== "" || tag !== "";
  return (
    <div className="mb-5 space-y-3">
      <div className="workspace-view-row">
        <div role="group" aria-label={t("nodes.statusGroup")} className="service-view-tabs">
          {facets.status.map((item) => {
            const selected = status === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={selected}
                onClick={() => onStatus(item.value === "all" || selected ? "all" : item.value)}
                className={cn("service-view-tab", selected && "is-active")}
              >
                {item.status ? <i className={cn("node-signal", `is-${item.status}`)} /> : null}
                <span>{item.label}</span>
                <span
                  className={cn(
                    "service-tab-count",
                    item.value === "revoked" && item.count > 0 && "text-rose",
                  )}
                >
                  {loading ? "—" : item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {facets.tags.length > 0 ? (
        <div
          role="group"
          aria-label={t("nodes.tagFilterGroup")}
          className="flex flex-wrap items-center gap-1.5"
        >
          <Tag className="size-3.5 text-stone" />
          <button
            type="button"
            aria-pressed={tag === ""}
            onClick={() => onTag("")}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors",
              tag === ""
                ? "bg-pine/15 text-pine"
                : "bg-paper-2 text-stone hover:text-ink",
            )}
          >
            {t("nodes.allTags")}
          </button>
          {facets.tags.map((item) => {
            const selected = tag.toLowerCase() === item.value.toLowerCase();
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={selected}
                onClick={() => onTag(selected ? "" : item.value)}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors",
                  selected
                    ? "bg-pine/15 text-pine"
                    : "bg-paper-2 text-stone hover:text-ink",
                )}
              >
                <span>{item.label}</span>
                <span className="font-mono text-[11px] opacity-75">{item.count}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="service-filter-bar">
        <SearchInput
          containerClassName="min-w-48 flex-1"
          value={q}
          onValueChange={onQuery}
          placeholder={t("nodes.searchPlaceholder")}
          aria-label={t("nodes.search")}
        />
        {filtered ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              onQuery("");
              onStatus("all");
              onTag("");
            }}
          >
            {t("nodes.clear")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function EmptyNodes({ onCreate, onImport }: { onCreate: () => void; onImport: () => void }) {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={Radio}
      title={t("nodes.emptyReason")}
      action={
        <>
          <Button type="button" onClick={onCreate}>
            {t("nodes.enroll")}
          </Button>
          <Button type="button" variant="outline" onClick={onImport}>
            {t("transfer.import")}
          </Button>
        </>
      }
    />
  );
}

function NodeCard({
  node,
  attention,
  onEdit,
  onDelete,
  onRotate,
  onExport,
}: {
  node: Node;
  attention?: number;
  onEdit: () => void;
  onDelete: () => void;
  onRotate: () => void;
  onExport: () => void;
}) {
  const { t } = useI18n();
  const outdated =
    node.status === "online" &&
    Boolean(node.version) &&
    Boolean(node.expectedVersion) &&
    node.version !== node.expectedVersion;
  const offlineDiag = node.status === "offline" && node.lastDiag ? describeDiagEvent(node.lastDiag) : null;
  return (
    <article className="node-directory-row" role="listitem">
      <Link
        to="/nodes/$nodeId"
        params={{ nodeId: node.id }}
        className="node-directory-link"
        aria-label={t("nodes.openServices", { name: node.name })}
      >
        <span className="node-directory-identity">
          <span className="flex flex-wrap items-center gap-1.5">
            <strong>{node.name}</strong>
            {(node.tags ?? []).map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-medium text-ink-soft shadow-border"
              >
                {item}
              </span>
            ))}
            {outdated ? (
              <span
                title={t("nodes.versionOutdatedHint", {
                  current: node.version ?? "",
                  expected: node.expectedVersion ?? "",
                })}
                className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300"
              >
                {t("nodes.versionOutdated", { expected: node.expectedVersion ?? "" })}
              </span>
            ) : null}
          </span>
          <small>
            {offlineDiag
              ? `${offlineDiag.title} · ${formatRelative(node.lastDiag!.time)}`
              : node.comment || node.addr || platformLabel(node.os, node.arch)}
          </small>
        </span>
        <StatusDot status={node.status} label={statusText(node.status)} />
        <span className="node-directory-services">
          <span>{t("nodes.services", { count: node.mappingCount })}</span>
          {attention ? (
            <small className="text-rose">{t("nodes.attention", { n: attention })}</small>
          ) : null}
        </span>
        <ArrowRight className="size-4 text-stone" />
      </Link>
      <NodeMenu
        node={node}
        onEdit={onEdit}
        onDelete={onDelete}
        onRotate={onRotate}
        onExport={onExport}
      />
    </article>
  );
}

function NodeMenu({
  node,
  onEdit,
  onDelete,
  onRotate,
  onExport,
}: {
  node: Node;
  onEdit: () => void;
  onDelete: () => void;
  onRotate: () => void;
  onExport: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const bye = useMutation({
    mutationFn: () => disconnectNode({ data: { id: node.id } }),
    onSuccess: () => {
      toast.message(t("nodes.disconnected"));
      void qc.invalidateQueries({ queryKey: ["umbra"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: () => revokeNode({ data: { id: node.id } }),
    onSuccess: () => {
      toast.message(t("nodes.revokedToast"));
      void qc.invalidateQueries({ queryKey: ["umbra"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <ActionMenu
      label={t("nodes.more", { name: node.name })}
      items={[
        { label: t("common.edit"), onSelect: onEdit },
        { label: t("transfer.exportNode"), onSelect: onExport },
        {
          label: t("nodes.rotate"),
          hidden: node.status === "revoked",
          onSelect: onRotate,
        },
        {
          label: t("nodes.downloadCa"),
          onSelect: () => {
            window.open(caDownloadURL(), "_blank", "noopener");
          },
        },
        {
          label: t("nodes.disconnect"),
          hidden: node.status !== "online",
          disabled: bye.isPending,
          onSelect: () => bye.mutate(),
        },
        {
          label: t("nodes.revoke"),
          hidden: node.status === "revoked",
          disabled: revoke.isPending,
          tone: "danger",
          onSelect: () => revoke.mutate(),
        },
        { label: t("common.delete"), tone: "danger", onSelect: onDelete },
      ]}
    />
  );
}

function TagInput({
  tags,
  onChange,
  suggestions = [],
}: {
  tags: string[];
  onChange: (next: string[]) => void;
  suggestions?: string[];
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const addTag = (raw: string) => {
    const pieces = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pieces.length) return;
    const next = [...tags];
    for (const p of pieces) {
      if (next.length >= 10) break;
      if (next.some((x) => x.toLowerCase() === p.toLowerCase())) continue;
      next.push(p.slice(0, 24));
    }
    onChange(next);
    setDraft("");
  };
  const removeTag = (target: string) => {
    onChange(tags.filter((x) => x !== target));
  };
  const availableSuggestions = suggestions.filter(
    (s) => !tags.some((x) => x.toLowerCase() === s.toLowerCase()),
  );
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{t("nodes.tags")}</Label>
      {tags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full bg-pine/12 px-2.5 py-0.5 text-xs font-medium text-pine"
            >
              <span>{item}</span>
              <button
                type="button"
                aria-label={t("nodes.removeTag", { tag: item })}
                onClick={() => removeTag(item)}
                className="rounded-full p-0.5 hover:bg-pine/20"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <Input
        value={draft}
        placeholder={t("nodes.tagsPlaceholder")}
        onChange={(e) => {
          const val = e.target.value;
          if (val.includes(",")) {
            addTag(val);
          } else {
            setDraft(val);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addTag(draft);
          } else if (e.key === "Backspace" && !draft && tags.length > 0) {
            onChange(tags.slice(0, -1));
          }
        }}
        onBlur={() => {
          if (draft.trim()) addTag(draft);
        }}
      />
      {availableSuggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          {availableSuggestions.slice(0, 8).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => addTag(item)}
              className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] text-stone hover:text-ink shadow-border"
            >
              + {item}
            </button>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-stone">{t("nodes.tagsHint")}</p>
    </div>
  );
}

function CreateNodeForm({
  onIssued,
  suggestions = [],
}: {
  onIssued: (v: Issued) => void;
  suggestions?: string[];
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [os, setOs] = useState<Platform>("linux");
  const [arch, setArch] = useState<Arch>("amd64");
  const [neverExpire, setNeverExpire] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const nameError = !name.trim()
    ? t("nodes.needName")
    : validNodeName(name)
      ? null
      : t("validate.nodeName");
  const showNameError = attempted || Boolean(name.trim()) ? nameError : null;
  const create = useMutation({
    mutationFn: () =>
      createNode({ data: { name: name.trim(), comment, os, arch, tags, neverExpire } }),
    onSuccess: (res) => {
      toast.success(t("nodes.issuedToast"), { id: "create-node" });
      onIssued({
        id: res.id,
        token: res.token,
        os,
        arch,
        name: name.trim(),
        installCmd: res.installCmd,
        userCmd: res.userCmd,
        dockerCmd: res.dockerCmd,
        listen: res.listen,
        caPem: res.caPem,
        binUrl: res.binUrl,
        hideNodeToken: res.hideNodeToken,
        expiresAt: res.expiresAt,
        neverExpire: res.neverExpire,
      });
    },
    onError: (e: Error) => toast.error(e.message, { id: "create-node" }),
  });

  return (
    <>
      <SheetHeader>
        <SheetTitle>{confirming ? t("nodes.confirmTitle") : t("nodes.enroll")}</SheetTitle>
        <SheetDescription>
          {confirming ? t("nodes.confirmHint") : t("nodes.enrollHint")}
        </SheetDescription>
      </SheetHeader>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          setAttempted(true);
          if (create.isPending || nameError) return;
          if (!confirming) {
            setConfirming(true);
            return;
          }
          toast.loading(t("nodes.registering"), { id: "create-node" });
          create.mutate();
        }}
      >
        <SheetBody className="flex flex-col gap-3">
          {confirming ? (
            <section className="rounded-lg bg-paper-2 p-5 text-sm leading-relaxed">
              <h3 className="text-xl font-semibold">{name.trim()}</h3>
              <p className="mt-2 text-xs text-stone">{platformLabel(os, arch)}</p>
              <p className="mt-1 text-ink-soft">
                {neverExpire ? t("nodes.neverExpires") : t("nodes.confirmTtl")}
              </p>
            </section>
          ) : (
            <>
              <TextField
                label={t("nodes.name")}
                required
                autoFocus
                value={name}
                error={showNameError ?? undefined}
                onBlur={() => setAttempted(true)}
                onChange={(e) => setName(e.target.value)}
                placeholder="home-nas"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField
                  label={t("nodes.os")}
                  value={os}
                  onValueChange={(v) => setOs(v as Platform)}
                  options={PLATFORMS.map((p) => ({ value: p.id, label: p.label }))}
                />
                <SelectField
                  label={t("nodes.arch")}
                  value={arch}
                  onValueChange={(v) => setArch(v as Arch)}
                  options={ARCHS.map((p) => ({ value: p.id, label: p.label }))}
                />
              </div>
              <TagInput tags={tags} onChange={setTags} suggestions={suggestions} />
              <TextAreaField
                label={t("nodes.comment")}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t("common.optional")}
              />
              <CheckField
                label={t("nodes.neverExpire")}
                hint={t("nodes.neverExpireHint")}
                checked={neverExpire}
                onChange={setNeverExpire}
              />
            </>
          )}
        </SheetBody>
        <SheetFooter className="flex items-center justify-between gap-3">
          <p className="text-xs text-stone" aria-live="polite">
            {confirming
              ? t("nodes.confirmHint")
              : name.trim()
                ? neverExpire
                  ? t("nodes.hintNamedNever")
                  : t("nodes.hintNamedTtl")
                : t("nodes.hintEmpty")}
          </p>
          <div className="flex shrink-0 gap-2">
            <SheetClose asChild>
              <Button type="button" variant="ghost">
                {t("common.cancel")}
              </Button>
            </SheetClose>
            {confirming ? (
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                {t("nodes.back")}
              </Button>
            ) : null}
            <Button type="submit" disabled={Boolean(nameError) || create.isPending}>
              {create.isPending
                ? t("nodes.issuing")
                : confirming
                  ? t("nodes.issue")
                  : t("nodes.next")}
            </Button>
          </div>
        </SheetFooter>
      </form>
    </>
  );
}

function EditNodeForm({
  node,
  suggestions = [],
  onDone,
}: {
  node: Node;
  suggestions?: string[];
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(node.name);
  const [comment, setComment] = useState(node.comment);
  const [tags, setTags] = useState<string[]>(node.tags ?? []);
  const [os, setOs] = useState<Platform>((node.os as Platform) || "linux");
  const [arch, setArch] = useState<Arch>((node.arch as Arch) || "amd64");
  const [neverExpire, setNeverExpire] = useState(Boolean(node.tokenNoExpiry));
  const [uninstallMode, setUninstallMode] = useState<"docker" | "user" | "bin">(
    node.os === "darwin" || node.os === "windows" ? "user" : "docker",
  );
  const diagQuery = useQuery({
    queryKey: ["umbra", "diagnostics", node.id],
    queryFn: () => getDiagnostics({ data: { nodeId: node.id, limit: 5 } }),
    enabled: node.status !== "online",
  });
  const save = useMutation({
    mutationFn: () =>
      updateNode({ data: { id: node.id, name, comment, os, arch, tags, neverExpire } }),
    onSuccess: () => {
      toast.success(t("nodes.updated"));
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const servicePlatform = os === "docker" ? "linux" : os;
  const uninstallCmd = nodeUninstallCmd(uninstallMode, servicePlatform, node.id);
  const doctorCmd = nodeDoctorCmd(
    uninstallMode === "bin" ? "bin" : "user",
    servicePlatform,
    node.id,
  );
  const outdated =
    node.status === "online" &&
    Boolean(node.version) &&
    Boolean(node.expectedVersion) &&
    node.version !== node.expectedVersion;
  const diagEvents = diagQuery.data?.events ?? (node.lastDiag ? [node.lastDiag] : []);

  return (
    <>
      <SheetHeader>
        <SheetTitle>{t("nodes.editTitle")}</SheetTitle>
        <SheetDescription>{t("nodes.editHint")}</SheetDescription>
      </SheetHeader>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !validNodeName(name) || save.isPending) return;
          save.mutate();
        }}
      >
        <SheetBody className="flex flex-col gap-3">
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-paper-2 p-3 text-xs">
            <div>
              <dt className="text-stone">{t("nodes.nodeStatus")}</dt>
              <dd className="mt-1">{statusText(node.status)}</dd>
            </div>
            <div>
              <dt className="text-stone">{t("nodes.lastSeen")}</dt>
              <dd className="mt-1">{formatRelative(node.lastSeen)}</dd>
            </div>
            <div>
              <dt className="text-stone">{t("nodes.addr")}</dt>
              <dd className="mt-1 break-all">{node.addr ?? t("nodes.notConnected")}</dd>
            </div>
            <div>
              <dt className="text-stone">{t("nodes.trafficRate")}</dt>
              <dd className="mt-1">
                {formatBytes(node.bytesIn + node.bytesOut)} /{" "}
                {formatBps((node.bpsIn ?? 0) + (node.bpsOut ?? 0))}
              </dd>
            </div>
            <div>
              <dt className="text-stone">{t("nodes.version")}</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-1.5 font-mono">
                <span>{node.version ? `v${node.version}` : t("nodes.versionUnknown")}</span>
                {outdated ? (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    {t("nodes.versionOutdated", { expected: node.expectedVersion ?? "" })}
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-stone">{t("nodes.credential")}</dt>
              <dd className="mt-1">
                {node.status === "revoked"
                  ? t("common.revoked")
                  : node.tokenNoExpiry
                    ? t("nodes.neverExpires")
                    : node.tokenExpiresAt
                      ? t("nodes.expiresAt", { when: formatRelative(node.tokenExpiresAt) })
                      : t("nodes.noExpiry")}
              </dd>
            </div>
          </dl>
          {outdated ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-ink-soft">
              {t("nodes.versionOutdatedHint", {
                current: node.version ?? "",
                expected: node.expectedVersion ?? "",
              })}
            </p>
          ) : null}
          {node.status !== "online" ? (
            <section className="space-y-2 rounded-lg border border-line bg-paper-2 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-ink">
                <AlertTriangle className="size-3.5 text-rose" />
                <span>{t("nodes.diagTitle")}</span>
              </div>
              {diagEvents.length > 0 ? (
                <ul className="space-y-2">
                  {diagEvents.slice(0, 3).map((ev, idx) => {
                    const summary = describeDiagEvent(ev);
                    return (
                      <li
                        key={`${ev.time}-${ev.ip}-${idx}`}
                        className="rounded-md bg-paper p-2.5 shadow-border"
                      >
                        <p className="font-medium text-ink">{summary.title}</p>
                        <p className="mt-0.5 text-ink-soft">{summary.hint}</p>
                        <p className="mt-1 font-mono text-[11px] text-stone">
                          {t("nodes.diagFromIp", { ip: ev.ip })} · {formatRelative(ev.time)}
                          {ev.detail ? ` · ${ev.detail}` : ""}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-stone">{t("nodes.diagNoEvents")}</p>
              )}
              <details className="rounded-md bg-paper p-2 shadow-border">
                <summary className="cursor-pointer font-medium text-ink">
                  {t("nodes.diagDoctorTitle")}
                </summary>
                <p className="mt-1.5 text-stone">{t("nodes.diagDoctorHint")}</p>
                <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded bg-paper-2 p-2 font-mono text-[11px]">
                  {doctorCmd}
                </pre>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => {
                    void navigator.clipboard.writeText(doctorCmd);
                    toast.success(t("nodes.doctorCopied"));
                  }}
                >
                  {t("nodes.copyDoctor")}
                </Button>
              </details>
            </section>
          ) : null}
          <TextField
            label={t("nodes.name")}
            required
            autoFocus
            value={name}
            error={
              !name.trim()
                ? t("nodes.needName")
                : validNodeName(name)
                  ? undefined
                  : t("validate.nodeName")
            }
            onChange={(e) => setName(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t("nodes.os")}
              value={os}
              onValueChange={(v) => setOs(v as Platform)}
              options={PLATFORMS.map((p) => ({ value: p.id, label: p.label }))}
            />
            <SelectField
              label={t("nodes.arch")}
              value={arch}
              onValueChange={(v) => setArch(v as Arch)}
              options={ARCHS.map((p) => ({ value: p.id, label: p.label }))}
            />
          </div>
          <TagInput tags={tags} onChange={setTags} suggestions={suggestions} />
          <TextAreaField
            label={t("nodes.comment")}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          {node.status !== "revoked" ? (
            <CheckField
              label={t("nodes.neverExpire")}
              hint={t("nodes.neverExpireEditHint")}
              checked={neverExpire}
              onChange={setNeverExpire}
            />
          ) : null}
          <details className="rounded-lg border border-line bg-paper-2 p-3 text-xs">
            <summary className="cursor-pointer font-medium text-ink">
              {t("nodes.uninstallTitle")}
            </summary>
            <p className="mt-1.5 text-stone">{t("nodes.uninstallHint")}</p>
            <div className="mt-2 grid grid-cols-3 gap-0.5 rounded-md bg-paper p-0.5 shadow-border">
              {(["docker", "user", "bin"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setUninstallMode(m)}
                  className={cn(
                    "h-7 rounded-sm px-2 text-xs font-medium",
                    uninstallMode === m ? "bg-paper-2 text-ink shadow-xs" : "text-stone hover:text-ink",
                  )}
                >
                  {m === "docker"
                    ? t("nodes.docker")
                    : m === "user"
                      ? t("nodes.userMode")
                      : t("nodes.binary")}
                </button>
              ))}
            </div>
            <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-all rounded bg-paper p-2.5 font-mono text-[11px] leading-relaxed text-ink shadow-border">
              {uninstallCmd}
            </pre>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => {
                void navigator.clipboard.writeText(uninstallCmd);
                toast.success(t("nodes.uninstallCopied"));
              }}
            >
              {t("nodes.copyUninstall")}
            </Button>
          </details>
        </SheetBody>
        <SheetFooter className="flex items-center justify-end gap-2">
          <SheetClose asChild>
            <Button type="button" variant="ghost">
              {t("common.cancel")}
            </Button>
          </SheetClose>
          <Button type="submit" disabled={!name.trim() || !validNodeName(name) || save.isPending}>
            {save.isPending ? t("common.saving") : t("common.save")}
          </Button>
        </SheetFooter>
      </form>
    </>
  );
}
