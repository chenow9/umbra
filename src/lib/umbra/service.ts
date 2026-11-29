import { t } from "../i18n/index.ts";
import type { Mapping, MappingMode, Proto } from "./types.ts";
import { validCidrs, validHost, validNodeName } from "./validate.ts";

export function needsPublicConfirm(current: MappingMode | null | undefined, next: MappingMode) {
  return next === "public" && current !== "public";
}

export function accessOptions(): { mode: MappingMode; label: string; description: string }[] {
  return [
    {
      mode: "visitor",
      label: t("mode.visitor.label"),
      description: t("access.visitor"),
    },
    {
      mode: "spa",
      label: t("mode.spa.label"),
      description: t("access.spa"),
    },
    {
      mode: "public",
      label: t("mode.public.label"),
      description: t("access.public"),
    },
  ];
}

export type ServiceInput = {
  name: string;
  nodeId: string;
  proto: Proto;
  mode: MappingMode;
  entryPort: number | null;
  localHost: string;
  localPort: number;
  maxConns: number;
  idleTimeoutSec: number;
  spaTtlSec: number;
  udpIdleTimeoutSec: number;
  rateKbps: number;
  allowCidrs: string;
};

export type ServiceField =
  "name" | "nodeId" | "localHost" | "localPort" | "entryPort" | "allowCidrs" | "advanced";

export type ServiceErrors = Partial<Record<ServiceField, string>>;

export function serviceErrors(input: ServiceInput): ServiceErrors {
  const errors: ServiceErrors = {};
  if (!input.name.trim()) errors.name = t("validate.name");
  else if (!validNodeName(input.name)) errors.name = t("validate.nodeName");
  if (!input.nodeId) errors.nodeId = t("validate.node");
  const host = input.localHost.trim();
  if (!host) errors.localHost = t("validate.host");
  else if (!validHost(host)) errors.localHost = t("validate.hostFormat");
  if (!validPort(input.localPort)) errors.localPort = t("validate.localPort");
  if (input.mode !== "visitor" && !validPort(input.entryPort))
    errors.entryPort = t("validate.entryPort");
  if (input.mode === "visitor" && input.entryPort !== null)
    errors.entryPort = t("validate.visitorPort");
  if (!validCidrs(input.allowCidrs)) errors.allowCidrs = t("validate.cidr");
  if (
    ![
      input.maxConns,
      input.idleTimeoutSec,
      input.spaTtlSec,
      input.udpIdleTimeoutSec,
      input.rateKbps,
    ].every((n) => Number.isSafeInteger(n) && n >= 0)
  )
    errors.advanced = t("validate.advanced");
  return errors;
}

export function validateService(input: ServiceInput): string | null {
  const errors = serviceErrors(input);
  return (
    errors.name ??
    errors.nodeId ??
    errors.localHost ??
    errors.localPort ??
    errors.entryPort ??
    errors.allowCidrs ??
    errors.advanced ??
    null
  );
}

function validPort(value: number | null) {
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 65535;
}

export type ServiceState = {
  kind: "ready" | "attention" | "pending" | "disabled";
  label: string;
  detail: string;
  next: string;
  tone: "online" | "error" | "pending" | "offline";
};

// Readiness is configuration evidence, never proof of external or application health.
export function serviceState(m: Mapping): ServiceState {
  if (!m.enabled)
    return {
      kind: "disabled",
      label: t("serviceState.disabled.label"),
      detail: t("serviceState.disabled.detail"),
      next: t("serviceState.disabled.next"),
      tone: "offline",
    };
  if (m.nodeStatus !== "online" || m.pushState === "pending_offline")
    return {
      kind: "attention",
      label: t(
        m.nodeStatus === "revoked" ? "serviceState.revoked.label" : "serviceState.offline.label",
      ),
      detail: t(
        m.nodeStatus === "revoked" ? "serviceState.revoked.detail" : "serviceState.offline.detail",
        { node: m.nodeName },
      ),
      next: t(
        m.nodeStatus === "revoked" ? "serviceState.revoked.next" : "serviceState.offline.next",
      ),
      tone: "error",
    };
  if (m.listenError || m.listenState === "error" || m.pushState === "error")
    return {
      kind: "attention",
      label: t("serviceState.configError.label"),
      detail: m.listenError || t("serviceState.configError.detailFallback"),
      next: t("serviceState.configError.next"),
      tone: "error",
    };
  if (m.pushState !== "acked")
    return {
      kind: "pending",
      label: t("serviceState.waitAck.label"),
      detail: t("serviceState.waitAck.detail"),
      next: t("serviceState.waitAck.next"),
      tone: "pending",
    };
  if (m.mode !== "visitor" && m.listenState !== "listening" && m.listenState !== "ready")
    return {
      kind: "pending",
      label: t("serviceState.waitListen.label"),
      detail: t("serviceState.waitListen.detail"),
      next: t("serviceState.waitListen.next"),
      tone: "pending",
    };
  if (
    m.maxConns > 0 &&
    (m.proto === "udp" ? (m.udpActive ?? m.activeConns) : m.activeConns) >= m.maxConns
  )
    return {
      kind: "attention",
      label: t("serviceState.full.label"),
      detail: t("serviceState.full.detail", { n: m.maxConns }),
      next: t("serviceState.full.next"),
      tone: "error",
    };
  if (m.lastProbeError)
    return {
      kind: "attention",
      label: t("serviceState.probeFail.label"),
      detail: t("serviceState.probeFail.detail"),
      next: t("serviceState.probeFail.next"),
      tone: "pending",
    };
  return {
    kind: "ready",
    label: t("serviceState.ready.label"),
    detail: t("serviceState.ready.detail"),
    next: t(
      m.mode === "visitor"
        ? "serviceState.ready.nextVisitor"
        : m.mode === "spa"
          ? "serviceState.ready.nextSpa"
          : "serviceState.ready.nextPublic",
    ),
    tone: "online",
  };
}

export function targetAddress(host: string, port: number) {
  return `${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`;
}

export function serviceSummary(mappings: Mapping[]) {
  const result = { total: mappings.length, ready: 0, attention: 0, pending: 0, disabled: 0 };
  for (const mapping of mappings) result[serviceState(mapping).kind]++;
  return result;
}

export function serviceMatches(m: Mapping, query: string) {
  const accessHay =
    m.mode === "visitor"
      ? "凭证访问 ticket access"
      : m.mode === "spa"
        ? "临时放行 knock spa"
        : "公开访问 public access";
  const text =
    `${m.name} ${m.nodeName} ${m.proto} ${m.mode} ${m.localHost} ${m.localPort} ${m.entryPort ?? ""} ${accessHay}`.toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function serviceCanConnect(mapping: Mapping): boolean {
  return serviceState({ ...mapping, lastProbeError: undefined }).kind === "ready";
}

export type ServicePreset = {
  id: string;
  label: string;
  defaultName: string;
  proto: Proto;
  localPort: number;
};

export const SERVICE_PRESETS: ServicePreset[] = [
  { id: "ssh", label: "SSH", defaultName: "ssh", proto: "tcp", localPort: 22 },
  { id: "http", label: "HTTP", defaultName: "web", proto: "tcp", localPort: 80 },
  { id: "https", label: "HTTPS", defaultName: "https", proto: "tcp", localPort: 443 },
  { id: "web-dev", label: "Web 8080", defaultName: "app", proto: "tcp", localPort: 8080 },
  { id: "rdp", label: "RDP", defaultName: "rdp", proto: "tcp", localPort: 3389 },
  { id: "postgres", label: "PostgreSQL", defaultName: "postgres", proto: "tcp", localPort: 5432 },
  { id: "mysql", label: "MySQL", defaultName: "mysql", proto: "tcp", localPort: 3306 },
  { id: "redis", label: "Redis", defaultName: "redis", proto: "tcp", localPort: 6379 },
];

export type ConnectShortcut = {
  id: string;
  label: string;
  command: string;
  href?: string;
};

function splitHostPort(addr: string): { host: string; port: string } | null {
  const trimmed = addr.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    if (end < 0 || trimmed[end + 1] !== ":") return null;
    const host = trimmed.slice(0, end + 1);
    const port = trimmed.slice(end + 2);
    return host && port ? { host, port } : null;
  }
  const idx = trimmed.lastIndexOf(":");
  if (idx <= 0) return null;
  const host = trimmed.slice(0, idx);
  const port = trimmed.slice(idx + 1);
  return host && port ? { host, port } : null;
}

/** Suggest one-click copyable connect commands for a mapped service. */
export function serviceConnectShortcuts(mapping: Mapping): ConnectShortcut[] {
  if (mapping.proto !== "tcp") return [];
  const addr =
    mapping.mode === "visitor" ? `127.0.0.1:${mapping.localPort}` : (mapping.entryAddress ?? "");
  const parsed = splitHostPort(addr);
  if (!parsed) return [];
  const { host, port } = parsed;
  const name = mapping.name.toLowerCase();
  const lp = mapping.localPort;
  const out: ConnectShortcut[] = [];
  const bareHost = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;

  if (lp === 22 || /\bssh\b/.test(name) || name.startsWith("ssh-") || name.endsWith("-ssh")) {
    out.push({
      id: "ssh",
      label: "SSH",
      command: port === "22" ? `ssh root@${bareHost}` : `ssh root@${bareHost} -p ${port}`,
    });
  }
  if (lp === 443 || lp === 8443 || name.includes("https")) {
    const url = port === "443" ? `https://${host}` : `https://${host}:${port}`;
    out.push({ id: "https", label: "HTTPS", command: url, href: url });
  } else if (
    lp === 80 ||
    lp === 8080 ||
    lp === 8096 ||
    lp === 3000 ||
    lp === 5173 ||
    lp === 8000 ||
    name.includes("http") ||
    name.includes("web") ||
    Boolean(mapping.lastProbePreview?.startsWith("HTTP/"))
  ) {
    const url = port === "80" ? `http://${host}` : `http://${host}:${port}`;
    out.push({ id: "http", label: "HTTP", command: url, href: url });
  }
  if (lp === 5432 || name.includes("postgres") || name.includes("pgsql")) {
    out.push({
      id: "postgres",
      label: "psql",
      command: `psql -h ${bareHost} -p ${port} -U postgres`,
    });
  }
  if (lp === 3306 || name.includes("mysql") || name.includes("mariadb")) {
    out.push({
      id: "mysql",
      label: "MySQL",
      command: `mysql -h ${bareHost} -P ${port} -u root -p`,
    });
  }
  if (lp === 6379 || name.includes("redis")) {
    out.push({
      id: "redis",
      label: "Redis",
      command: `redis-cli -h ${bareHost} -p ${port}`,
    });
  }
  if (lp === 3389 || name.includes("rdp")) {
    out.push({
      id: "rdp",
      label: "RDP",
      command: `mstsc /v:${host}:${port}`,
    });
  }
  return out;
}

export function serviceGateReason(mapping: Mapping): string | undefined {
  if (serviceCanConnect(mapping)) return undefined;
  const state = serviceState(mapping);
  if (mapping.nodeStatus !== "online") return t("connect.needOnline");
  if (state.kind === "disabled") return t("connect.needEnabled");
  if (state.kind === "pending") return t("connect.needReady");
  return state.next;
}
