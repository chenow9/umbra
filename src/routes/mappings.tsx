import { createFileRoute, redirect } from "@tanstack/react-router";
import { MappingsPage } from "@/components/pages/mappings-page";

export type ServiceViewFilter = "attention" | "pending" | "disabled";
export type ServiceProtoFilter = "tcp" | "udp";
export type ServiceModeFilter = "visitor" | "spa" | "public";

export type MappingsSearch = {
  node?: string;
  service?: string;
  create?: boolean;
  view?: ServiceViewFilter;
  proto?: ServiceProtoFilter;
  mode?: ServiceModeFilter;
};

function parseView(raw: unknown): ServiceViewFilter | undefined {
  return raw === "attention" || raw === "pending" || raw === "disabled" ? raw : undefined;
}
function parseProto(raw: unknown): ServiceProtoFilter | undefined {
  return raw === "tcp" || raw === "udp" ? raw : undefined;
}
function parseMode(raw: unknown): ServiceModeFilter | undefined {
  return raw === "visitor" || raw === "spa" || raw === "public" ? raw : undefined;
}

export const Route = createFileRoute("/mappings")({
  validateSearch: (raw: Record<string, unknown>): MappingsSearch => ({
    service: typeof raw.service === "string" && raw.service.trim() ? raw.service.trim() : undefined,
    create: raw.create === true || raw.create === "true" || raw.create === "1" ? true : undefined,
    node: typeof raw.node === "string" && raw.node.trim() ? raw.node.trim() : undefined,
    view: parseView(raw.view),
    proto: parseProto(raw.proto),
    mode: parseMode(raw.mode),
  }),
  beforeLoad: ({ search }) => {
    if (search.node)
      throw redirect({
        to: "/nodes/$nodeId",
        params: { nodeId: search.node },
        search: {
          service: search.service,
          create: search.create,
          view: search.view,
          proto: search.proto,
          mode: search.mode,
        },
        replace: true,
      });
  },
  component: MappingsPage,
});
