import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { Maximize2Icon } from "lucide-react";
import { useRef, useState, type WheelEvent } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import {
  closeThreadFamily,
  openThreadFamily,
  useThreadFamilyViewStore,
} from "~/threadFamilyViewStore";
import {
  useAnyEnvironmentHiding,
  useHiddenThreadKeys,
  useVisibleThreadShells,
} from "../../state/entities";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { useChatCanvas } from "./ChatCanvasContext";
import { resolveThreadFamilyStrip } from "./threadFamilyStrip";
import { ThreadFamilyMap } from "./ThreadFamilyMap";

function useThreadFamily(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly rootThreadId: ThreadId;
  readonly enabled: boolean;
}) {
  const supported =
    useAtomValue(serverEnvironment.configValueAtom(input.environmentId))?.threadFamilyActivity ===
    true;
  // Asking by root lets every thread of a family share one read.
  const query = useEnvironmentQuery(
    supported && input.enabled
      ? orchestrationEnvironment.threadFamilyActivity({
          environmentId: input.environmentId,
          input: { threadId: input.rootThreadId },
        })
      : null,
  );
  const hiddenKeys = useHiddenThreadKeys();
  const hiding = useAnyEnvironmentHiding();
  const visibleShells = useVisibleThreadShells(hiding);
  const keyOf = (threadId: ThreadId) =>
    scopedThreadKey(scopeThreadRef(input.environmentId, threadId));
  const visibleKeys = new Set(
    visibleShells.map((shell) => scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))),
  );
  // While hiding, a thread the shell left out may be a hidden one. Subagents follow their parent.
  const isShown = (thread: {
    readonly id: ThreadId;
    readonly relationshipToParent: string | null;
  }) =>
    thread.id === input.threadId ||
    (!hiddenKeys.has(keyOf(thread.id)) &&
      (!hiding || visibleKeys.has(keyOf(thread.id)) || thread.relationshipToParent === "subagent"));
  const all = query.data?.threads ?? [];
  const shown = new Set(all.filter(isShown).map((thread) => thread.id));
  return {
    supported,
    failed: query.error !== null,
    loaded: query.data !== null,
    nowSeconds: Math.floor(query.dataUpdatedAt / 1000),
    threads: all.filter(
      (thread) =>
        shown.has(thread.id) &&
        (thread.relationshipToParent !== "subagent" ||
          thread.id === input.threadId ||
          (thread.parentThreadId !== null && shown.has(thread.parentThreadId))),
    ),
  };
}

/** The strip lies over the chat's scroller, which would otherwise not see the wheel. */
function scrollChat(event: WheelEvent<HTMLElement>) {
  event.currentTarget
    .closest("[data-chat-canvas]")
    ?.querySelector(".messages-timeline-scroll")
    ?.scrollBy({ top: event.deltaY });
}

/** The open thread's family: beside the chat while there is room, and large on request. */
export function ThreadFamilyView(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly rootThreadId: ThreadId;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const canvas = useChatCanvas();
  const stripEnabled = useClientSettings((settings) => settings.threadFamilyStripEnabled);
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const open = useThreadFamilyViewStore((state) => state.openKey === scopedThreadKey(threadRef));
  const strip = stripEnabled && canvas !== null ? resolveThreadFamilyStrip(canvas) : null;
  const family = useThreadFamily({
    environmentId: props.environmentId,
    threadId: props.threadId,
    rootThreadId: props.rootThreadId,
    enabled: open || strip !== null,
  });
  const [dialogWidth, setDialogWidth] = useState(0);
  const dialogContentRef = useRef<HTMLDivElement | null>(null);
  const measureDialog = (element: HTMLDivElement | null) => {
    dialogContentRef.current = element;
    if (element === null) return;
    setDialogWidth(element.clientWidth);
    return observeResize(element, ([entry]) => {
      if (entry) setDialogWidth(Math.floor(entry.contentRect.width));
    });
  };
  return (
    <>
      {strip !== null && family.threads.length > 1 ? (
        <div
          className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2"
          style={{ left: strip.left, width: strip.width }}
          onWheel={scrollChat}
          data-thread-family-strip
        >
          <ThreadFamilyMap
            threads={family.threads}
            currentThreadId={props.threadId}
            nowSeconds={family.nowSeconds}
            width={strip.width}
            maxHeight={strip.maxHeight}
            surface="chat"
            action={
              <ThreadFamilyExpandButton
                environmentId={props.environmentId}
                threadId={props.threadId}
              />
            }
            onOpenThread={props.onOpenThread}
          />
        </div>
      ) : null}
      <Dialog open={open} onOpenChange={(next) => (next ? null : closeThreadFamily())}>
        <DialogPopup className="max-w-6xl" initialFocus={dialogContentRef}>
          <DialogHeader>
            <DialogTitle>{gt`Thread family`}</DialogTitle>
            <DialogDescription>
              <T>Thicker means more turns. Drops are subagents. Long pauses are shortened.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div ref={measureDialog} tabIndex={-1} className="min-h-40 w-full outline-none">
              {family.threads.length > 0 && dialogWidth > 0 ? (
                <ThreadFamilyMap
                  threads={family.threads}
                  currentThreadId={props.threadId}
                  nowSeconds={family.nowSeconds}
                  width={dialogWidth}
                  surface="dialog"
                  onOpenThread={(threadId) => {
                    closeThreadFamily();
                    props.onOpenThread(threadId);
                  }}
                />
              ) : family.supported && !family.failed && !family.loaded ? (
                <div className="flex h-40 items-center justify-center">
                  <Spinner />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {family.supported
                    ? gt`Could not load this thread's family.`
                    : gt`Update this environment's server to see its thread families.`}
                </p>
              )}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function ThreadFamilyExpandButton(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const label = gt`Show thread family`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={label}
          onClick={() => openThreadFamily(scopeThreadRef(props.environmentId, props.threadId))}
        />
      }
      label={label}
    >
      <Maximize2Icon />
    </SharedTooltipTrigger>
  );
}
