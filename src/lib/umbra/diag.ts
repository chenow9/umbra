import { t } from "../i18n/index.ts";
import type { DiagEvent } from "./types.ts";

export type DiagSummary = {
  title: string;
  hint: string;
};

/** Map a backend gate DiagEvent into a localized failure summary and remediation hint. */
export function describeDiagEvent(ev: DiagEvent): DiagSummary {
  const reason = ev.reason || "";
  const stage = ev.stage || "";
  const detail = (ev.detail || "").toLowerCase();

  if (stage === "tls") {
    if (detail.includes("first record does not look like a tls")) {
      return {
        title: t("diag.tlsPlainMismatchTitle"),
        hint: t("diag.tlsPlainMismatchHint"),
      };
    }
    return {
      title: t("diag.tlsErrorTitle"),
      hint: t("diag.tlsErrorHint"),
    };
  }
  if (reason === "invalid_or_expired_node_token") {
    return {
      title: t("diag.tokenInvalidTitle"),
      hint: t("diag.tokenInvalidHint"),
    };
  }
  if (reason === "invalid_or_expired_visit_ticket") {
    return {
      title: t("diag.ticketInvalidTitle"),
      hint: t("diag.ticketInvalidHint"),
    };
  }
  if (stage === "preface") {
    return {
      title: t("diag.prefaceErrorTitle"),
      hint: t("diag.prefaceErrorHint"),
    };
  }
  if (reason === "session_quota") {
    return {
      title: t("diag.quotaTitle"),
      hint: t("diag.quotaHint"),
    };
  }
  if (ev.kind === "disconnect") {
    if (reason === "eof") {
      return {
        title: t("diag.disconnectEofTitle"),
        hint: t("diag.disconnectEofHint"),
      };
    }
    if (reason === "timeout") {
      return {
        title: t("diag.disconnectTimeoutTitle"),
        hint: t("diag.disconnectTimeoutHint"),
      };
    }
    if (reason === "connection_reset") {
      return {
        title: t("diag.disconnectResetTitle"),
        hint: t("diag.disconnectResetHint"),
      };
    }
    if (reason === "closed_by_server") {
      return {
        title: t("diag.disconnectServerTitle"),
        hint: t("diag.disconnectServerHint"),
      };
    }
    return {
      title: t("diag.disconnectGenericTitle"),
      hint: t("diag.disconnectGenericHint"),
    };
  }
  return {
    title: t("diag.genericTitle", { stage: stage || ev.kind }),
    hint: t("diag.genericHint"),
  };
}
