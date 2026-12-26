import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { MAX_THREAD_FAMILY_DISTANCE } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { T, useGT } from "gt-react";
import { Maximize2Icon, MessagesSquareIcon, PaletteIcon } from "lucide-react";
import { useRef, useState, type WheelEvent } from "react";

import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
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
import { Switch } from "../ui/switch";
import { Toggle } from "../ui/toggle";
import { useChatCanvas } from "./ChatCanvasContext";
import { resolveThreadFamilyStrip } from "./threadFamilyStrip";
import { type ColoringThread, ThreadFamilyColorPicker } from "./ThreadFamilyColorPicker";
import { ThreadFamilyMap } from "./ThreadFamilyMap";

/** Beside the chat, only the families this one talked to; the large view goes all the way down. */
const STRIP_DISTANCE = 1;
const DIALOG_DISTANCE = MAX_THREAD_FAMILY_DISTANCE;

const isColor = (value: string): value is ProjectIconColor =>
  PROJECT_ICON_COLORS.some((color) => color.value === value);

function useThreadFamily(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly rootThreadId: ThreadId;
  readonly enabled: boolean;
  readonly maxDistance: number;
}) {
  const supported =
    useAtomValue(serverEnvironment.configValueAtom(input.environmentId))?.threadFamilyActivity ===
    true;
  // Asking by root lets every thread of a family share one read.
  const query = useEnvironmentQuery(
    supported && input.enabled
      ? orchestrationEnvironment.threadFamilyActivity({
          environmentId: input.environmentId,
          input: { threadId: input.rootThreadId, maxDistance: input.maxDistance },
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
  const threads = all.filter(
    (thread) =>
      shown.has(thread.id) &&
      (thread.relationshipToParent !== "subagent" ||
        thread.id === input.threadId ||
        (thread.parentThreadId !== null && shown.has(thread.parentThreadId))),
  );
  return {
    supported,
    failed: query.error !== null,
    loaded: query.data !== null,
    activity: { threads, messages: query.data?.messages ?? [] },
    hasOtherFamilies: threads.some((thread) => thread.distance > 0),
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
  const showMessages = useClientSettings((settings) => settings.threadFamilyMessagesShown);
  const style = useClientSettings((settings) => settings.threadFamilyStyle);
  const savedColors = useClientSettings((settings) => settings.threadFamilyColors);
  const [coloring, setColoring] = useState<ColoringThread | null>(null);
  const family = useThreadFamily({
    environmentId: props.environmentId,
    threadId: props.threadId,
    rootThreadId: props.rootThreadId,
    enabled: open || strip !== null,
    maxDistance: open ? DIALOG_DISTANCE : STRIP_DISTANCE,
  });
  const { threads } = family.activity;
  const colorKey = (threadId: ThreadId) =>
    scopedThreadKey(scopeThreadRef(props.environmentId, threadId));
  const colors: Record<string, ProjectIconColor> = {};
  for (const { id } of threads) {
    const color = savedColors[colorKey(id)];
    if (color !== undefined && isColor(color)) colors[id] = color;
  }
  const pickColor = (threadId: ThreadId, anchor: HTMLElement) => {
    const title = threads.find((thread) => thread.id === threadId)?.title;
    if (title !== undefined) setColoring({ threadId, title, anchor });
  };
  const saveColor = (threadId: ThreadId, color: ProjectIconColor | null) => {
    const key = colorKey(threadId);
    const others = Object.fromEntries(
      Object.entries(savedColors).filter(([savedKey]) => savedKey !== key),
    );
    void updateClientSettings({
      threadFamilyColors: color === null ? others : { ...others, [key]: color },
    });
  };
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
      {strip !== null &&
      threads.some(
        (thread) => thread.id !== props.threadId && (thread.distance === 0 || showMessages),
      ) ? (
        <div
          className="pointer-events-none absolute top-1/2 z-10 -translate-y-1/2"
          style={{ left: strip.left, width: strip.width }}
          onWheel={scrollChat}
          data-thread-family-strip
        >
          <ThreadFamilyMap
            family={family.activity}
            currentThreadId={props.threadId}
            style={style}
            colors={colors}
            maxDistance={showMessages ? STRIP_DISTANCE : 0}
            width={strip.width}
            maxHeight={strip.maxHeight}
            surface="chat"
            action={
              <>
                {family.hasOtherFamilies ? (
                  <ThreadFamilyMessagesToggle shown={showMessages} />
                ) : null}
                <ThreadFamilyColorButton onPick={(anchor) => pickColor(props.threadId, anchor)} />
                <ThreadFamilyExpandButton
                  environmentId={props.environmentId}
                  threadId={props.threadId}
                />
              </>
            }
            onPickColor={pickColor}
            onOpenThread={props.onOpenThread}
          />
        </div>
      ) : null}
      <Dialog open={open} onOpenChange={(next) => (next ? null : closeThreadFamily())}>
        <DialogPopup className="max-w-6xl" initialFocus={dialogContentRef}>
          <DialogHeader>
            <DialogTitle>{gt`Thread family`}</DialogTitle>
            <DialogDescription>
              <T>
                Above is where a thread came from, and beside it are its forks. Below are threads it
                exchanged messages with.
              </T>
            </DialogDescription>
            {family.hasOtherFamilies ? (
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
                <Switch
                  checked={showMessages}
                  onCheckedChange={(checked) =>
                    void updateClientSettings({ threadFamilyMessagesShown: Boolean(checked) })
                  }
                />
                <T>Messages between threads</T>
              </label>
            ) : null}
          </DialogHeader>
          <DialogPanel>
            <div ref={measureDialog} tabIndex={-1} className="min-h-40 w-full outline-none">
              {threads.length > 0 && dialogWidth > 0 ? (
                <ThreadFamilyMap
                  family={family.activity}
                  currentThreadId={props.threadId}
                  style={style}
                  colors={colors}
                  maxDistance={showMessages ? DIALOG_DISTANCE : 0}
                  width={dialogWidth}
                  surface="dialog"
                  guide={<T>Click a thread to open it. Right-click to color it.</T>}
                  onPickColor={pickColor}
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
      <ThreadFamilyColorPicker
        thread={coloring}
        color={coloring === null ? undefined : colors[coloring.threadId]}
        onPick={(color) => {
          if (coloring !== null) saveColor(coloring.threadId, color);
        }}
        onClose={() => setColoring(null)}
      />
    </>
  );
}

function ThreadFamilyColorButton(props: { readonly onPick: (anchor: HTMLElement) => void }) {
  const gt = useGT();
  const label = gt`Color this thread`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={label}
          onClick={(event) => props.onPick(event.currentTarget)}
        />
      }
      label={label}
    >
      <PaletteIcon />
    </SharedTooltipTrigger>
  );
}

function ThreadFamilyMessagesToggle(props: { readonly shown: boolean }) {
  const gt = useGT();
  const label = props.shown ? gt`Hide messages between threads` : gt`Show messages between threads`;
  return (
    <SharedTooltipTrigger
      render={
        <Toggle
          size="xs"
          variant="ghost"
          aria-label={gt`Messages between threads`}
          pressed={props.shown}
          onPressedChange={(shown) =>
            void updateClientSettings({ threadFamilyMessagesShown: shown })
          }
        />
      }
      label={label}
    >
      <MessagesSquareIcon />
    </SharedTooltipTrigger>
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
