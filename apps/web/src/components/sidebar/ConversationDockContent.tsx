import { T, useGT } from "gt-react";
import { AlarmClockIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";

export type ConversationDockView = "working" | "settled" | "snoozed";

export function ConversationDockViews({
  value,
  onChange,
  settledCount,
  snoozedCount,
}: {
  value: ConversationDockView;
  onChange: (value: ConversationDockView) => void;
  settledCount: number;
  snoozedCount: number;
}) {
  const gt = useGT();
  return (
    <div data-conversation-dock-views="" role="group" aria-label={gt("Conversation view")}>
      <button type="button" aria-pressed={value === "working"} onClick={() => onChange("working")}>
        <T context="sidebar section">Working</T>
      </button>
      <button type="button" aria-pressed={value === "settled"} onClick={() => onChange("settled")}>
        <T context="sidebar section">Settled</T> <span>{settledCount}</span>
      </button>
      {snoozedCount > 0 ? (
        <SidebarHeaderIconButton
          label={gt("Snoozed chats ({count})", { count: snoozedCount })}
          aria-pressed={value === "snoozed"}
          onClick={() => onChange(value === "snoozed" ? "working" : "snoozed")}
        >
          <AlarmClockIcon />
        </SidebarHeaderIconButton>
      ) : null}
    </div>
  );
}

/** Four compact chats share the strip; each view retains its own scroll position. */
export function ConversationDockContent({
  fixedHeader,
  children,
  viewKey = "working",
  onReachEnd,
}: ComponentProps<"div"> & {
  fixedHeader?: ReactNode;
  viewKey?: string;
  onReachEnd?: (() => void) | undefined;
}) {
  const gt = useGT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores the strip scroller's DOM scroll position for each view
  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollLeft = positions.current.get(viewKey) ?? 0;
  }, [viewKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- non-passive wheel listener that turns vertical wheel input into horizontal strip scrolling
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaX !== 0 || event.shiftKey || event.ctrlKey) return;
      event.preventDefault();
      const delta =
        event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? node.clientWidth : 1);
      node.scrollLeft += delta;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <>
      <div data-conversation-dock-tray="">
        <div
          ref={scrollRef}
          data-conversation-dock-scroll=""
          tabIndex={0}
          role="region"
          aria-label={gt("Chat strip")}
          onScroll={(event) => {
            const node = event.currentTarget;
            positions.current.set(viewKey, node.scrollLeft);
            if (node.scrollLeft + node.clientWidth >= node.scrollWidth - 32) onReachEnd?.();
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            const node = event.currentTarget;
            const direction =
              event.key === "ArrowRight" || event.key === "PageDown"
                ? 1
                : event.key === "ArrowLeft" || event.key === "PageUp"
                  ? -1
                  : 0;
            if (!direction) return;
            event.preventDefault();
            node.scrollLeft +=
              direction * (event.key.startsWith("Page") ? node.clientWidth : node.clientWidth / 4);
          }}
        >
          {children}
        </div>
      </div>
      <div data-conversation-dock-controls="">{fixedHeader}</div>
    </>
  );
}
