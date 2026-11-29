import test from "node:test";
import assert from "node:assert/strict";
import {
  SERVICE_PRESETS,
  needsPublicConfirm,
  serviceCanConnect,
  serviceConnectShortcuts,
  serviceGateReason,
  serviceState,
  serviceSummary,
  serviceMatches,
  targetAddress,
  validateService,
  type ServiceInput,
} from "./service.ts";
import type { Mapping } from "./types.ts";
const ready = {
  id: "one",
  name: "工作电脑",
  nodeName: "studio",
  nodeId: "node",
  proto: "tcp",
  mode: "visitor",
  enabled: true,
  nodeStatus: "online",
  pushState: "acked",
  listenState: "ready",
  activeConns: 0,
  maxConns: 1024,
  localHost: "::1",
  localPort: 22,
  entryPort: null,
} as Mapping;
test("gated connect actions explain node offline", () => {
  assert.match(serviceGateReason({ ...ready, nodeStatus: "offline" }) ?? "", /节点离线/);
  assert.equal(serviceGateReason(ready), undefined);
});

test("pending visitor configuration is not ready, even with an online node", () => {
  assert.equal(serviceState({ ...ready, pushState: "pending" }).kind, "pending");
  assert.equal(serviceState({ ...ready, nodeStatus: "offline" }).kind, "attention");
  assert.equal(serviceState({ ...ready, nodeStatus: "revoked" }).label, "节点已吊销");
});
test("closed SPA and ticket access are normal authorization states, not faults", () => {
  assert.equal(serviceState(ready).kind, "ready");
  assert.equal(
    serviceState({ ...ready, mode: "spa", listenState: "listening", reach: "closed" }).kind,
    "ready",
  );
  assert.match(serviceState(ready).detail, /仍需实际验证/);
});
test("disabled, listener failure and UDP saturation remain distinct", () => {
  assert.equal(serviceState({ ...ready, enabled: false, nodeStatus: "offline" }).kind, "disabled");
  assert.equal(serviceState({ ...ready, listenError: "bind failed" }).kind, "attention");
  assert.equal(
    serviceState({ ...ready, proto: "udp", udpActive: 10, maxConns: 10 }).label,
    "连接已满",
  );
});
test("summary includes every node without assuming successful target probes", () => {
  assert.deepEqual(
    serviceSummary([
      ready,
      { ...ready, nodeId: "other", nodeStatus: "offline" },
      { ...ready, pushState: "pending" },
      { ...ready, enabled: false },
    ]),
    { total: 4, ready: 1, attention: 1, pending: 1, disabled: 1 },
  );
});
test("search matches ports, node and access language together", () => {
  assert.equal(serviceMatches(ready, "studio 22 凭证"), true);
  assert.equal(serviceMatches(ready, "studio 3306"), false);
  assert.equal(targetAddress("::1", 22), "[::1]:22");
  assert.equal(targetAddress("[::1]", 22), "[::1]:22");
});
const input: ServiceInput = {
  name: "SSH",
  nodeId: "node",
  proto: "tcp",
  mode: "visitor",
  localHost: "127.0.0.1",
  localPort: 22,
  entryPort: null,
  maxConns: 1024,
  idleTimeoutSec: 0,
  spaTtlSec: 60,
  udpIdleTimeoutSec: 60,
  rateKbps: 0,
  allowCidrs: "",
};
test("real target and public entry ports must be explicit and valid", () => {
  assert.equal(validateService(input), null);
  for (const port of [0, -1, 65536, 22.5, NaN])
    assert.ok(validateService({ ...input, localPort: port }));
  assert.ok(validateService({ ...input, mode: "public" }));
  assert.equal(validateService({ ...input, mode: "public", entryPort: 22022 }), null);
  assert.ok(validateService({ ...input, maxConns: NaN }));
});

test("public access needs a second confirm when leaving a closed mode", () => {
  assert.equal(needsPublicConfirm("visitor", "public"), true);
  assert.equal(needsPublicConfirm("spa", "public"), true);
  assert.equal(needsPublicConfirm(undefined, "public"), true);
  assert.equal(needsPublicConfirm("public", "public"), false);
  assert.equal(needsPublicConfirm("visitor", "spa"), false);
});

test("service names follow the same character rules as node names", () => {
  assert.ok(validateService({ ...input, name: "!!!bad" }));
  assert.equal(validateService({ ...input, name: "工作室 SSH" }), null);
});

test("hostnames and CIDRs are validated like ports", () => {
  assert.ok(validateService({ ...input, localHost: "not_a_host!!!" }));
  assert.ok(validateService({ ...input, allowCidrs: "not-a-cidr" }));
  assert.equal(validateService({ ...input, localHost: "localhost" }), null);
  assert.equal(validateService({ ...input, localHost: "::1" }), null);
  assert.equal(validateService({ ...input, allowCidrs: "10.0.0.0/8" }), null);
});

test("a failed probe requests attention but does not prevent retrying or connecting", () => {
  const failed = { ...ready, lastProbeError: "EOF" };
  assert.equal(serviceState(failed).kind, "attention");
  assert.equal(serviceCanConnect(failed), true);
  assert.equal(serviceCanConnect({ ...failed, nodeStatus: "offline" }), false);
});

test("service presets and connect shortcuts cover common TCP protocols", () => {
  assert.ok(SERVICE_PRESETS.some((p) => p.id === "ssh" && p.localPort === 22));
  assert.ok(SERVICE_PRESETS.some((p) => p.id === "postgres" && p.localPort === 5432));

  const sshShortcuts = serviceConnectShortcuts({
    ...ready,
    mode: "public",
    localPort: 22,
    entryAddress: "gate.example.com:20022",
  });
  assert.equal(sshShortcuts[0]?.command, "ssh root@gate.example.com -p 20022");

  const webShortcuts = serviceConnectShortcuts({
    ...ready,
    name: "admin-web",
    mode: "spa",
    localPort: 8080,
    entryAddress: "gate.example.com:18080",
  });
  assert.equal(webShortcuts[0]?.command, "http://gate.example.com:18080");
  assert.equal(webShortcuts[0]?.href, "http://gate.example.com:18080");

  const pgShortcuts = serviceConnectShortcuts({
    ...ready,
    name: "db",
    mode: "public",
    localPort: 5432,
    entryAddress: "[::1]:15432",
  });
  assert.equal(pgShortcuts[0]?.command, "psql -h ::1 -p 15432 -U postgres");

  assert.deepEqual(serviceConnectShortcuts({ ...ready, proto: "udp", mode: "public", entryAddress: "gate:53" }), []);
});
