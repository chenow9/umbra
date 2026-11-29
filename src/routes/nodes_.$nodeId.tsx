import { createFileRoute } from "@tanstack/react-router";
import { MappingsPage } from "@/components/pages/mappings-page";
import type { ServiceModeFilter, ServiceProtoFilter, ServiceViewFilter } from "./mappings";

export const Route = createFileRoute("/nodes_/$nodeId")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): {
    service?: string;
    create?: boolean;
    view?: ServiceViewFilter;
    proto?: ServiceProtoFilter;
    mode?: ServiceModeFilter;
  } => ({
    service: typeof raw.service === "string" && raw.service.trim() ? raw.service.trim() : undefined,
    create: raw.create === true || raw.create === "true" || raw.create === "1" ? true : undefined,
    view:
      raw.view === "attention" || raw.view === "pending" || raw.view === "disabled"
        ? raw.view
        : undefined,
    proto: raw.proto === "tcp" || raw.proto === "udp" ? raw.proto : undefined,
    mode:
      raw.mode === "visitor" || raw.mode === "spa" || raw.mode === "public" ? raw.mode : undefined,
  }),
  component: NodeServicesPage,
});

function NodeServicesPage() {
  const { nodeId } = Route.useParams();
  return <MappingsPage key={nodeId} nodeId={nodeId} />;
}
