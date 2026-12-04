import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

/** Translate this known Codex routing error without guessing the cause of other failures. */
export function explainProviderConnectionError(
  message: string,
  status: OrchestrationV2TurnItem["status"] = "failed",
  resolve: MFunctionType = mFallback,
): { label: string; detail: string } | null {
  if (!/\bworkspace routing discovery (?:failed|timed out)\b/iu.test(message)) return null;

  switch (status) {
    case "running":
      return {
        label: resolve(msg("Codex is reconnecting")),
        detail: resolve(
          msg("Codex is having trouble reaching ChatGPT. It is retrying automatically."),
        ),
      };
    case "completed":
      return {
        label: resolve(msg("Codex reconnected")),
        detail: resolve(msg("The connection recovered and the turn continued.")),
      };
    case "interrupted":
    case "cancelled":
      return {
        label: resolve(msg("Codex reconnection stopped")),
        detail: resolve(
          msg("The connection attempt was stopped. You can retry when you are ready."),
        ),
      };
    default:
      return {
        label: resolve(msg("Codex couldn't connect")),
        detail: resolve(
          msg(
            "Codex couldn't reach ChatGPT to continue. Check your connection, then retry. If it keeps happening, try again shortly.",
          ),
        ),
      };
  }
}
