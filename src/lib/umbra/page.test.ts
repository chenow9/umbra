import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  defaultGroupOpen,
  filterAudit,
  filterMappings,
  filterNodeOptions,
  groupMappings,
  mappingFacets,
  mergeNodeOptions,
  nodeFacets,
  preferredNodeId,
  sortMappings,
} from "./page.ts";
import type { MappingGroup } from "./page.ts";
import type { Mapping, Node } from "./types.ts";

function node(partial: Partial<Node> & Pick<Node, "id" | "name">): Node {
  return {
    comment: "",
    status: "offline",
    addr: null,
    version: null,
    os: "linux",
    arch: "amd64",
    lastSeen: null,
    enabled: true,
    createdAt: "2026-08-28T00:00:00Z",
    mappingCount: 0,
    bytesIn: 0,
    bytesOut: 0,
    ...partial,
  };
}

function mapping(partial: Partial<Mapping> & Pick<Mapping, "id" | "nodeId" | "nodeName">): Mapping {
  return {
    nodeStatus: "offline",
    name: partial.id,
    proto: "tcp",
    mode: "public",
    entryPort: 18000,
    localHost: "127.0.0.1",
    localPort: 22,
    enabled: true,
    listenState: "listening",
    listenError: null,
    pushState: "acked",
    bytesIn: 0,
    bytesOut: 0,
    activeConns: 0,
    lastProbeAt: null,
    lastProbePreview: null,
    grantUntil: null,
    maxConns: 64,
    rateKbps: 0,
    allowCidrs: "",
    createdAt: "2026-08-28T00:00:00Z",
    updatedAt: "2026-08-28T00:00:00Z",
    ...partial,
  };
}

describe("groupMappings", () => {
  const rows = [
    mapping({
      id: "b",
      nodeId: "n2",
      nodeName: "load-204",
      nodeStatus: "offline",
      name: "ssh",
      entryPort: 22022,
    }),
    mapping({
      id: "a",
      nodeId: "n1",
      nodeName: "load-111",
      nodeStatus: "online",
      name: "web",
      entryPort: 18080,
    }),
    mapping({
      id: "c",
      nodeId: "n1",
      nodeName: "load-111",
      nodeStatus: "online",
      name: "dns",
      entryPort: 53,
      proto: "udp",
    }),
    mapping({
      id: "e",
      nodeId: "n1",
      nodeName: "load-111",
      nodeStatus: "online",
      name: "private",
      entryPort: 1,
      mode: "spa",
    }),
    mapping({
      id: "d",
      nodeId: "n1",
      nodeName: "load-111",
      nodeStatus: "online",
      name: "visit",
      entryPort: null,
      mode: "visitor",
    }),
  ];

  it("filters then groups online nodes first and sorts modes before ports", () => {
    const groups = groupMappings(rows);
    assert.deepEqual(
      groups.map((g) => g.nodeId),
      ["n1", "n2"],
    );
    assert.deepEqual(
      groups[0].items.map((m) => m.id),
      ["c", "a", "e", "d"],
    );
    assert.deepEqual(
      groups[0].items.map((m) => m.mode),
      ["public", "public", "spa", "visitor"],
    );
  });

  it("keeps proto filter before grouping", () => {
    const groups = groupMappings(rows, { proto: "udp" });
    assert.equal(groups.length, 1);
    assert.equal(groups[0].items.length, 1);
    assert.equal(groups[0].items[0].id, "c");
  });
});

describe("sortMappings", () => {
  it("orders public, spa and visitor within each node", () => {
    const rows = [
      mapping({ id: "visitor", nodeId: "n1", nodeName: "node", mode: "visitor", entryPort: null }),
      mapping({ id: "spa", nodeId: "n1", nodeName: "node", mode: "spa", entryPort: 1 }),
      mapping({ id: "public", nodeId: "n1", nodeName: "node", mode: "public", entryPort: 65535 }),
    ];

    assert.deepEqual(
      sortMappings(rows).map((m) => m.id),
      ["public", "spa", "visitor"],
    );
  });
});

describe("nodeFacets", () => {
  const rows: Node[] = [
    node({ id: "a", name: "studio", status: "online", os: "darwin" }),
    node({ id: "b", name: "home-nas", status: "offline", os: "linux" }),
    node({ id: "c", name: "edge-hk", status: "offline", os: "darwin" }),
    node({ id: "d", name: "old-box", status: "revoked", os: "windows" }),
    node({ id: "e", name: "mac-mini", status: "offline", os: "darwin" }),
  ];

  it("counts status", () => {
    const facets = nodeFacets(rows);
    assert.deepEqual(
      facets.status.map((s) => [s.value, s.count]),
      [
        ["all", 5],
        ["online", 1],
        ["offline", 3],
        ["revoked", 1],
      ],
    );
  });

  it("narrows status by search and aggregates tag facets", () => {
    const bySearch = nodeFacets(rows, { q: "darwin" });
    assert.equal(bySearch.status.find((s) => s.value === "all")?.count, 3);
    assert.equal(bySearch.status.find((s) => s.value === "online")?.count, 1);

    const tagged = [
      node({ id: "t1", name: "gpu-1", status: "online", tags: ["GPU", "prod"] }),
      node({ id: "t2", name: "gpu-2", status: "offline", tags: ["gpu"] }),
      node({ id: "t3", name: "nas", status: "online", tags: ["home"] }),
    ];
    const tf = nodeFacets(tagged, { tag: "gpu" });
    assert.equal(tf.status.find((s) => s.value === "all")?.count, 2);
    assert.deepEqual(
      tf.tags.map((x) => [x.value, x.count]),
      [
        ["GPU", 2],
        ["home", 1],
        ["prod", 1],
      ],
    );
  });
});

describe("mappingFacets", () => {
  it("counts nodes, protos and modes from the current rows", () => {
    const rows = [
      mapping({
        id: "a",
        nodeId: "n1",
        nodeName: "load-111",
        nodeStatus: "online",
        proto: "tcp",
        mode: "spa",
      }),
      mapping({
        id: "b",
        nodeId: "n1",
        nodeName: "load-111",
        nodeStatus: "online",
        proto: "udp",
        mode: "public",
      }),
      mapping({
        id: "c",
        nodeId: "n2",
        nodeName: "load-204",
        nodeStatus: "offline",
        proto: "tcp",
        mode: "spa",
      }),
    ];
    const facets = mappingFacets(rows);
    assert.deepEqual(
      facets.nodes.map((n) => [n.label, n.count]),
      [
        ["load-111", 2],
        ["load-204", 1],
      ],
    );
    assert.deepEqual(
      facets.protos.map((p) => [p.value, p.count]),
      [
        ["tcp", 2],
        ["udp", 1],
      ],
    );
    assert.equal(facets.modes.find((m) => m.value === "spa")?.count, 2);
    assert.equal(facets.modes.find((m) => m.value === "spa")?.label, "spa");
    assert.equal(facets.modes.find((m) => m.value === "spa")?.hint, "来源 IP 临时授权");
    assert.equal(facets.modes.find((m) => m.value === "public")?.label, "public");
    assert.equal(facets.modes.find((m) => m.value === "public")?.hint, "公开访问");
    assert.equal(facets.nodes[0].status, "online");
    assert.equal(facets.nodes[1].status, "offline");
  });
});

describe("preferredNodeId", () => {
  it("keeps an explicit node and otherwise picks the first online one", () => {
    const nodes = [
      { value: "n1", label: "load-111", count: 2, status: "online" as const },
      { value: "n2", label: "load-204", count: 1, status: "offline" as const },
    ];
    assert.equal(preferredNodeId(nodes, "n2"), "n2");
    assert.equal(preferredNodeId(nodes), "n1");
  });
});

describe("mergeNodeOptions", () => {
  it("keeps mapping counts and adds nodes that have none", () => {
    const merged = mergeNodeOptions(
      [{ value: "n1", label: "load-111", count: 45, status: "online" }],
      [
        { id: "n1", name: "load-111", status: "online" },
        { id: "n2", name: "spare", status: "offline" },
      ],
    );
    assert.deepEqual(
      merged.map((n) => [n.value, n.count]),
      [
        ["n1", 45],
        ["n2", 0],
      ],
    );
  });
});

describe("filterNodeOptions", () => {
  it("filters by node name", () => {
    const nodes = [
      { value: "n1", label: "load-111", count: 2 },
      { value: "n2", label: "edge-hk", count: 1 },
    ];
    assert.deepEqual(
      filterNodeOptions(nodes, "hk").map((n) => n.value),
      ["n2"],
    );
  });
});

describe("filterMappings", () => {
  it("matches node name in search", () => {
    const rows = [mapping({ id: "a", nodeId: "n1", nodeName: "load-111", name: "ssh" })];
    assert.equal(filterMappings(rows, { q: "111" }).length, 1);
    assert.equal(filterMappings(rows, { q: "204" }).length, 0);
  });
});

describe("defaultGroupOpen", () => {
  it("opens every group when there are few nodes", () => {
    const open = defaultGroupOpen([
      { nodeId: "a", nodeName: "a", nodeStatus: "offline", items: [] },
      { nodeId: "b", nodeName: "b", nodeStatus: "online", items: [] },
    ]);
    assert.equal(open.a, true);
    assert.equal(open.b, true);
  });

  it("opens only online groups when there are many nodes", () => {
    const groups: MappingGroup[] = ["a", "b", "c", "d", "e"].map((id, i) => ({
      nodeId: id,
      nodeName: id,
      nodeStatus: i === 0 ? "online" : "offline",
      items: [],
    }));
    const open = defaultGroupOpen(groups);
    assert.equal(open.a, true);
    assert.equal(open.b, false);
  });

  it("opens only the focused node", () => {
    const open = defaultGroupOpen(
      [
        { nodeId: "a", nodeName: "a", nodeStatus: "online", items: [] },
        { nodeId: "b", nodeName: "b", nodeStatus: "online", items: [] },
      ],
      "b",
    );
    assert.equal(open.a, false);
    assert.equal(open.b, true);
  });
});

describe("filterAudit", () => {
  it("treats enroll as the same action as create", () => {
    const rows = [
      {
        id: 1,
        ts: "2026-09-20T00:00:00Z",
        actor: "owner",
        action: "node.enroll",
        target: "nde_1",
        targetName: "home-nas",
        detail: "",
      },
    ];
    assert.equal(filterAudit(rows, { action: "node.create", page: 1, size: 10 }).length, 1);
    assert.equal(filterAudit(rows, { action: "node.update", page: 1, size: 10 }).length, 0);
  });
});
