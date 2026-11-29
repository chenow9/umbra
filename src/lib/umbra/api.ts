import type { ServiceInput } from "./service";
import type {
  ConfigBundle,
  ImportBinding,
  ImportPreview,
  ImportResult,
} from "./transfer";
import type {
  Node,
  AuditItem,
  ControlFrameRow,
  DiagnosticsResponse,
  Mapping,
  Overview,
  ProbeResult,
  TrafficView,
  VisitorIssued,
  VisitorTicket,
} from "./types";
import type { ListPage } from "./page";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (r.status === 204) return undefined as T;
  const text = await r.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!r.ok) {
    const err = data as { error?: string; errors?: string[] };
    throw new ApiError(
      err?.error || err?.errors?.[0] || text || r.statusText,
      r.status,
      data,
    );
  }
  return data as T;
}

export type OwnerAuthNext =
  "setup_password" | "enroll_2fa" | "login" | "authenticated" | "save_recovery_codes";

export type OwnerStatus = {
  required: boolean;
  configured: boolean;
  signedIn: boolean;
  twoFactorRequired: boolean;
  twoFactorConfigured: boolean;
  next: OwnerAuthNext;
  migrationProofRequired: boolean;
  recoveryRemaining?: number;
};

export type TwoFactorEnrollment = {
  issuer: string;
  account: string;
  secret: string;
  otpauthUri: string;
  qrPng?: string;
};

export function getOwnerStatus() {
  return api<OwnerStatus>("/v1/auth");
}

export function setupOwnerPassword({ data }: { data: { password: string } }) {
  return api<{ ok: true; next: OwnerAuthNext }>("/v1/setup", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function loginOwnerPassword({
  data,
}: {
  data: { password: string; totp?: string; recoveryCode?: string; migrationCode?: string };
}) {
  return api<{ ok: true; next: OwnerAuthNext }>("/v1/login", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function logoutOwnerSession() {
  return api<{ ok: true }>("/v1/logout", { method: "POST" });
}

export function getTwoFactorEnrollment() {
  return api<TwoFactorEnrollment>("/v1/2fa/enrollment");
}

export function confirmTwoFactorEnrollment({ data }: { data: { code: string } }) {
  return api<{ ok: true; next: OwnerAuthNext; recoveryCodes: string[] }>(
    "/v1/2fa/enrollment/confirm",
    {
      method: "POST",
      body: JSON.stringify(data),
    },
  );
}

export function enableTwoFactor({ data }: { data: { password: string } }) {
  return api<{ ok: true; next: OwnerAuthNext }>("/v1/2fa/enable", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function disableTwoFactor({
  data,
}: {
  data: { password: string; totp?: string; recoveryCode?: string };
}) {
  return api<{ ok: true }>("/v1/2fa/disable", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function replaceTwoFactor({
  data,
}: {
  data: { password: string; totp?: string; recoveryCode?: string };
}) {
  return api<{ ok: true; next: OwnerAuthNext }>("/v1/2fa/replace", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function regenerateRecoveryCodes({
  data,
}: {
  data: { password: string; totp?: string; recoveryCode?: string };
}) {
  return api<{ ok: true; recoveryCodes: string[] }>("/v1/2fa/recovery/regenerate", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function changeOwnerPassword({
  data,
}: {
  data: { current: string; new: string; totp?: string; recoveryCode?: string };
}) {
  return api<{ ok: true }>("/v1/password", { method: "POST", body: JSON.stringify(data) });
}

export function listNodes() {
  return api<Node[]>("/v1/nodes");
}

export function queryNodes(data: {
  q?: string;
  status?: string;
  os?: string;
  tag?: string;
  page: number;
  size: number;
}) {
  const q = new URLSearchParams();
  q.set("page", String(data.page));
  q.set("size", String(data.size));
  if (data.q) q.set("q", data.q);
  if (data.status) q.set("status", data.status);
  if (data.os) q.set("os", data.os);
  if (data.tag) q.set("tag", data.tag);
  return api<ListPage<Node>>(`/v1/nodes?${q}`);
}

export function getDiagnostics({
  data,
}: { data?: { nodeId?: string; limit?: number } } = {}) {
  const q = new URLSearchParams();
  if (data?.nodeId) q.set("nodeId", data.nodeId);
  if (data?.limit) q.set("limit", String(data.limit));
  const s = q.toString();
  return api<DiagnosticsResponse>(`/v1/diagnostics${s ? `?${s}` : ""}`);
}

export function listMappings() {
  return api<Mapping[]>("/v1/mappings");
}

export function queryMappings(data: {
  q?: string;
  nodeId?: string;
  proto?: string;
  mode?: string;
  reach?: string;
  page: number;
  size: number;
}) {
  const q = new URLSearchParams();
  q.set("page", String(data.page));
  q.set("size", String(data.size));
  if (data.q) q.set("q", data.q);
  if (data.nodeId) q.set("nodeId", data.nodeId);
  if (data.proto) q.set("proto", data.proto);
  if (data.mode) q.set("mode", data.mode);
  if (data.reach) q.set("reach", data.reach);
  return api<ListPage<Mapping>>(`/v1/mappings?${q}`);
}

export function getOverview() {
  return api<Overview>("/v1/overview");
}

export function listAudit() {
  return api<AuditItem[]>("/v1/audit");
}

export function queryAudit(data: { q?: string; action?: string; page: number; size: number }) {
  const q = new URLSearchParams();
  q.set("page", String(data.page));
  q.set("size", String(data.size));
  if (data.q) q.set("q", data.q);
  if (data.action) q.set("action", data.action);
  return api<ListPage<AuditItem>>(`/v1/audit?${q}`);
}

export function listFrames() {
  return api<ControlFrameRow[]>("/v1/frames");
}

export function queryFrames(data: { page: number; size: number }) {
  const q = new URLSearchParams();
  q.set("page", String(data.page));
  q.set("size", String(data.size));
  return api<ListPage<ControlFrameRow>>(`/v1/frames?${q}`);
}

export function getTraffic({
  data,
}: { data?: { range?: string; mappingId?: string; nodeId?: string } } = {}) {
  const q = new URLSearchParams();
  if (data?.range) q.set("range", data.range);
  if (data?.mappingId) q.set("mappingId", data.mappingId);
  if (data?.nodeId) q.set("nodeId", data.nodeId);
  const s = q.toString();
  return api<TrafficView>(`/v1/traffic${s ? `?${s}` : ""}`);
}

export function createNode({
  data,
}: {
  data: {
    name: string;
    comment?: string;
    os: string;
    arch: string;
    tags?: string[];
    neverExpire?: boolean;
  };
}) {
  return api<{
    id: string;
    token: string;
    os: string;
    arch: string;
    expiresAt?: string;
    neverExpire?: boolean;
    installCmd?: string;
    userCmd?: string;
    dockerCmd?: string;
    listen?: string;
    caURL?: string;
    caPem?: string;
    binUrl?: string;
    hideNodeToken?: boolean;
  }>("/v1/nodes", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function getNodeBootstrap({ data }: { data: { id: string } }) {
  return api<{ token: string }>(`/v1/nodes/${encodeURIComponent(data.id)}/bootstrap`);
}

export function rotateNodeToken({ data }: { data: { id: string; neverExpire?: boolean } }) {
  return api<{
    token: string;
    graceSec: number;
    expiresAt?: string;
    neverExpire?: boolean;
    installCmd?: string;
    userCmd?: string;
    dockerCmd?: string;
    listen?: string;
    caPem?: string;
    binUrl?: string;
    hideNodeToken?: boolean;
  }>(`/v1/nodes/${encodeURIComponent(data.id)}/rotate`, {
    method: "POST",
    body:
      data.neverExpire === undefined
        ? undefined
        : JSON.stringify({ neverExpire: data.neverExpire }),
  });
}

export function logoutAllOwnerSessions() {
  return api<{ ok: true }>("/v1/logout-all", { method: "POST" });
}

export function helloNode({ data }: { data: { id: string } }) {
  return api<{ ok: true; pushed: number }>(`/v1/nodes/${encodeURIComponent(data.id)}/hello`, {
    method: "POST",
  });
}

export function disconnectNode({ data }: { data: { id: string } }) {
  return api<void>(`/v1/nodes/${encodeURIComponent(data.id)}/disconnect`, { method: "POST" });
}

export function revokeNode({ data }: { data: { id: string } }) {
  return api<void>(`/v1/nodes/${encodeURIComponent(data.id)}/revoke`, { method: "POST" });
}

export function updateNode({
  data,
}: {
  data: {
    id: string;
    name?: string;
    comment?: string;
    os?: string;
    arch?: string;
    tags?: string[];
    neverExpire?: boolean;
  };
}) {
  const { id, ...body } = data;
  return api<Node>(`/v1/nodes/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteNode({ data }: { data: { id: string; force?: boolean } }) {
  return api<{ ok: true }>(`/v1/nodes/${encodeURIComponent(data.id)}/delete`, {
    method: "POST",
    body: JSON.stringify({ force: Boolean(data.force) }),
  });
}

export function createMapping({ data }: { data: ServiceInput }) {
  return api<Mapping>("/v1/mappings", { method: "POST", body: JSON.stringify(data) });
}

export function updateMapping({ data }: { data: ServiceInput & { id: string } }) {
  const { id, ...body } = data;
  return api<Mapping>(`/v1/mappings/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function setMappingEnabled({ data }: { data: { id: string; enabled: boolean } }) {
  return api<{ ok: true }>(`/v1/mappings/${encodeURIComponent(data.id)}/enabled`, {
    method: "POST",
    body: JSON.stringify({ enabled: data.enabled }),
  });
}

export function deleteMapping({ data }: { data: { id: string } }) {
  return api<{ ok: true }>(`/v1/mappings/${encodeURIComponent(data.id)}/delete`, {
    method: "POST",
  });
}

export function knockMapping({ data }: { data: { id: string; ip?: string } }) {
  return api<{ until: string; ip: string; ttlSec: number }>(
    `/v1/mappings/${encodeURIComponent(data.id)}/knock`,
    {
      method: "POST",
      body: JSON.stringify(data.ip ? { ip: data.ip } : {}),
    },
  );
}

export function probeMapping({ data }: { data: { id: string } }) {
  return api<ProbeResult>(`/v1/mappings/${encodeURIComponent(data.id)}/probe`, { method: "POST" });
}

export function visitMapping({ data }: { data: { id: string } }) {
  return api<ProbeResult>(`/v1/mappings/${encodeURIComponent(data.id)}/visit`, { method: "POST" });
}

export function issueVisitor({ data }: { data: { id: string; label?: string } }) {
  return api<VisitorIssued>(`/v1/mappings/${encodeURIComponent(data.id)}/visitor`, {
    method: "POST",
    body: JSON.stringify({ label: data.label }),
  });
}

export function listTickets({ data }: { data?: { mappingId?: string } } = {}) {
  const q = data?.mappingId ? `?mappingId=${encodeURIComponent(data.mappingId)}` : "";
  return api<VisitorTicket[]>(`/v1/tickets${q}`);
}

export function revokeTicket({ data }: { data: { id: string } }) {
  return api<{ ok: true }>(`/v1/tickets/${encodeURIComponent(data.id)}/delete`, { method: "POST" });
}

export function caDownloadURL() {
  return "/v1/ca";
}

export function exportConfig({
  data,
}: {
  data: { nodes: { id: string; serviceIds?: string[] }[] };
}) {
  return api<ConfigBundle>("/v1/export", { method: "POST", body: JSON.stringify(data) });
}

export function previewConfigImport({
  data,
}: {
  data: { bundle: ConfigBundle; bindings?: ImportBinding[] };
}) {
  return api<ImportPreview>("/v1/import/preview", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function applyConfigImport({
  data,
}: {
  data: { bundle: ConfigBundle; bindings: ImportBinding[] };
}) {
  return api<ImportResult>("/v1/import", { method: "POST", body: JSON.stringify(data) });
}
