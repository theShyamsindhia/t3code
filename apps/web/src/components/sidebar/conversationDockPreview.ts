import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../../i18n/messages";

export function dockPreviewText(text: string): string {
  const plain = text
    .slice(0, 2_000)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|>\s*)/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > 240 ? `${plain.slice(0, 239).trimEnd()}…` : plain;
}

function activityText(item: OrchestrationV2TurnItem, resolve: MessageResolver): string {
  switch (item.type) {
    case "assistant_message":
      return item.text;
    case "command_execution":
      return (
        item.title ||
        (item.status === "completed"
          ? resolve(msg("Ran {command}", { command: item.input }))
          : resolve(msg("Running {command}", { command: item.input })))
      );
    case "file_change":
      return (
        item.title ||
        (item.status === "completed"
          ? resolve(msg("Changed {fileName}", { fileName: item.fileName }))
          : resolve(msg("Editing {fileName}", { fileName: item.fileName })))
      );
    case "dynamic_tool":
      return item.title || item.toolName || resolve(msg("Using a tool"));
    case "file_search":
      return (
        item.title ||
        (item.pattern
          ? resolve(msg("Searching files for {pattern}", { pattern: item.pattern }))
          : resolve(msg("Searching files")))
      );
    case "web_search":
      return (
        item.title ||
        (item.patterns?.length
          ? resolve(msg("Searching the web for {patterns}", { patterns: item.patterns.join(", ") }))
          : resolve(msg("Searching the web")))
      );
    case "subagent":
      return item.progress || item.title || resolve(msg("Working with an agent"));
    case "proposed_plan":
      return item.markdown;
    default:
      return "";
  }
}

/** Uses visible items from the current run, never another turn's conclusion. */
export function conversationDockPreview(
  shell: Pick<
    OrchestrationV2ThreadShell,
    | "activeRunId"
    | "latestRunId"
    | "pendingRuntimeRequest"
    | "activityRunStatus"
    | "status"
    | "lastError"
    | "pendingBackgroundTasks"
  >,
  projection: Pick<OrchestrationV2ThreadProjection, "visibleTurnItems"> | null,
  resolve: MessageResolver = m,
): { label: string; text: string } {
  const runId = shell.activeRunId ?? shell.latestRunId;
  const items = (projection?.visibleTurnItems ?? [])
    .map((row) => row.item)
    .filter((item) => item.runId === runId)
    .sort(
      (a, b) =>
        DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt) ||
        b.ordinal - a.ordinal,
    );
  const request = shell.pendingRuntimeRequest;
  if (request && request.kind !== "auth_refresh") {
    const item = items.find((item) => "requestId" in item && item.requestId === request.id);
    const text =
      item?.type === "user_input_request"
        ? item.questions.map((question) => question.question).join(" ")
        : item?.type === "approval_request"
          ? item.prompt
          : undefined;
    return {
      label:
        request.kind === "user_input"
          ? resolve(msg("Needs your input"))
          : resolve(msg("Needs approval")),
      text: dockPreviewText(text || resolve(msg("Open this chat to respond."))),
    };
  }
  const status = shell.activityRunStatus ?? shell.status;
  if (status === "failed") {
    return {
      label: resolve(msg("Failed", { $context: "thread status" })),
      text: dockPreviewText(
        shell.lastError || resolve(msg("Open this chat to see what went wrong.")),
      ),
    };
  }
  const working = ["preparing", "starting", "running", "waiting"].includes(status);
  if (working) {
    const text = items.map((item) => activityText(item, resolve)).find((text) => text.trim());
    return {
      label: resolve(msg("Working", { $context: "thread status" })),
      text: dockPreviewText(
        text ||
          (projection
            ? resolve(msg("Waiting for the next update…"))
            : resolve(msg("Loading latest activity…"))),
      ),
    };
  }
  if (status === "completed" && backgroundWorkHoldsCompletion(shell.pendingBackgroundTasks ?? [])) {
    const tasks = shell.pendingBackgroundTasks?.filter((task) => task.kind !== "command");
    return {
      label: resolve(msg("Waiting on background work")),
      text: dockPreviewText(
        tasks
          ?.map((task) => task.description)
          .filter(Boolean)
          .join(" · ") || resolve(msg("The agent will continue when background work finishes.")),
      ),
    };
  }
  const reply = items.find(
    (item) => item.type === "assistant_message" && !item.streaming && item.text.trim(),
  );
  return {
    label:
      status === "interrupted" || status === "cancelled"
        ? resolve(msg("Stopped", { $context: "thread status" }))
        : status === "queued"
          ? resolve(msg("Queued", { $context: "thread status" }))
          : resolve(msg("Last reply", { $context: "label above the latest agent reply" })),
    text:
      reply?.type === "assistant_message"
        ? dockPreviewText(reply.text)
        : projection
          ? resolve(msg("No reply in this turn yet."))
          : resolve(msg("Loading last reply…")),
  };
}
