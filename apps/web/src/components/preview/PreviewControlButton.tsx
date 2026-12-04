import type { PreviewAutomationControl } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Hand, Play } from "lucide-react";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import { previewBridge } from "./previewBridge";

export function PreviewControlButton({
  tabId,
  control,
  controller,
}: {
  tabId: string;
  control: PreviewAutomationControl;
  controller: "human" | "agent" | "none";
}) {
  const gt = useGT();
  const [pending, setPending] = useState(false);
  const paused = control === "paused";
  const label = paused
    ? gt("Resume", { $context: "button, hands browser control back to the agent" })
    : gt("Take over", { $context: "button, takes browser control from the agent" });
  const owner = paused
    ? gt("You", { $context: "who controls the browser tab" })
    : controller === "agent"
      ? gt("Agent", { $context: "who controls the browser tab" })
      : null;
  const ariaLabel = paused
    ? gt("You has browser control. Resume")
    : controller === "agent"
      ? gt("Agent has browser control. Take over")
      : gt("Agent access ready. Take over");
  const Icon = paused ? Play : Hand;

  const toggle = async () => {
    if (!previewBridge || pending) return;
    setPending(true);
    try {
      await previewBridge.automation.setPaused(tabId, !paused);
    } catch {
      toastManager.add({ type: "error", title: gt("Couldn’t change browser control. Try again.") });
    } finally {
      setPending(false);
    }
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={ariaLabel}
            disabled={pending}
            onClick={() => void toggle()}
            className="flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-muted px-2.5 text-xs text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50"
          />
        }
      >
        <Icon className="size-3" />
        {owner ? `${owner} · ` : ""}
        {label}
      </TooltipTrigger>
      <TooltipPopup>
        {paused
          ? gt("You’re in control. Resume lets the agent inspect this page and continue.")
          : control === "needs-snapshot"
            ? gt("Agent access resumed. A fresh snapshot is required before its next action.")
            : controller === "agent"
              ? gt("The agent is using this tab. Click or type in the page to take over.")
              : gt("Agent access is ready. Take over to keep its actions paused in this tab.")}
      </TooltipPopup>
    </Tooltip>
  );
}
