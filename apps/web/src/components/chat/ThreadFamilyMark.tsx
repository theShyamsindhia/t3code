import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import type {
  ThreadFamilyDrawing,
  ThreadFamilyMark,
} from "@t3tools/client-runtime/state/thread-family-map";
import type { OrchestrationV2ThreadFamilyMember } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { part, plural, useGT } from "gt-react";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "~/projectIconColors";
import { textDirection } from "~/textDirection";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const MAX_SUBAGENT_DOTS = 16;
const MAX_SUBAGENT_ROW = 10;
/** How much of its colour a name keeps, nearest first; the rest is the surface behind it. */
const LABEL_TONES = ["100%", "86%", "72%", "66%", "60%", "56%"] as const;

/** What every style of family drawing gets; each lays out and draws `drawing` its own way. */
export interface ThreadFamilyStyleProps<Drawing extends ThreadFamilyDrawing> {
  readonly drawing: Drawing;
  readonly surface: "chat" | "dialog";
  readonly currentThreadId: ThreadId;
  readonly pointedId: ThreadId | null;
  /** The threads that lead to the one pointed at. The rest fade. */
  readonly route: ReadonlySet<ThreadId> | null;
  readonly colorOf: (threadId: ThreadId) => ProjectIconColor | undefined;
  readonly onPoint: (threadId: ThreadId, pointed: boolean) => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onPickColor: (threadId: ThreadId, anchor: HTMLElement) => void;
}

export const familyColorClassName = (color: ProjectIconColor | undefined) =>
  color === undefined
    ? "text-[var(--app-theme-accent,var(--primary))]"
    : projectIconColorClassName(color);

export const familyLabelColor = (tone: number) =>
  `color-mix(in oklab, var(--foreground) ${LABEL_TONES[Math.min(tone, LABEL_TONES.length - 1)]}, var(--family-surface))`;

export const familyLabelClassName = (mark: ThreadFamilyMark, current: boolean) =>
  current ? "text-sm font-medium" : mark.tone > 1 ? "text-2xs" : "text-xs";

export function useHiddenForksLabel(): (hiddenForks: number) => string {
  const gt = useGT();
  return (hiddenForks) =>
    gt`${plural({ hiddenForks }, { one: part`+${{ hiddenForks }} fork`, other: part`+${{ hiddenForks }} forks` })}`;
}

/** The part of a drawing that is one thread: point for its details, click to open it. */
export function ThreadFamilyMarkButton(
  props: Pick<
    ThreadFamilyStyleProps<ThreadFamilyDrawing>,
    "currentThreadId" | "route" | "onPoint" | "onOpenThread" | "onPickColor"
  > & {
    readonly mark: ThreadFamilyMark;
    readonly style: CSSProperties;
    readonly children: ReactNode;
  },
) {
  const hiddenForksLabel = useHiddenForksLabel();
  const { thread, hiddenForks } = props.mark;
  const current = thread.id === props.currentThreadId;
  return (
    <button
      type="button"
      aria-label={
        hiddenForks > 0 ? `${thread.title}, ${hiddenForksLabel(hiddenForks)}` : thread.title
      }
      aria-current={current ? "page" : undefined}
      className={cn(
        "pointer-events-auto absolute cursor-pointer rounded-md outline-none transition-opacity duration-200 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 motion-reduce:transition-none",
        props.route !== null && !props.route.has(thread.id) && "opacity-25",
      )}
      style={props.style}
      onPointerEnter={() => props.onPoint(thread.id, true)}
      onPointerLeave={() => props.onPoint(thread.id, false)}
      onFocus={() => props.onPoint(thread.id, true)}
      onBlur={() => props.onPoint(thread.id, false)}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        props.onPickColor(thread.id, event.currentTarget);
      }}
      onClick={() => {
        if (!current) props.onOpenThread(thread.id);
      }}
    >
      {props.children}
    </button>
  );
}

/** The open thread's subagents, a dot each. */
export function SubagentDots(props: {
  readonly subagents: ReadonlyArray<OrchestrationV2ThreadFamilyMember>;
  /** In pairs up both sides of a line that ends here, or in a row centred below. */
  readonly placement: "beside" | "below";
  readonly x: number;
  readonly y: number;
  readonly currentThreadId: ThreadId;
  readonly className: string | undefined;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const { subagents, x, y } = props;
  const beside = props.placement === "beside";
  const shown = subagents.slice(0, beside ? MAX_SUBAGENT_DOTS : MAX_SUBAGENT_ROW);
  const count = subagents.length;
  const label = gt`${plural({ count }, { one: part`${{ count }} subagent`, other: part`${{ count }} subagents` })}`;
  const height = beside ? Math.ceil(shown.length / 2) * 11 + 6 : 14;
  const width = beside ? 34 : shown.length * 13 + 6;
  return (
    <Menu>
      <SharedTooltipTrigger
        side="right"
        label={label}
        render={
          <MenuTrigger
            render={
              <button
                type="button"
                aria-label={label}
                className={cn(
                  "pointer-events-auto absolute cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
                  props.className,
                )}
                style={{ left: x - width / 2, top: beside ? y - height : y, width, height }}
              />
            }
          />
        }
      >
        {shown.map((thread, index) => (
          <span
            key={thread.id}
            aria-hidden
            className={cn(
              "absolute size-1 rounded-full bg-current",
              thread.id === props.currentThreadId ? "ring-2 ring-current" : "opacity-55",
            )}
            style={
              beside
                ? {
                    left: width / 2 + (index % 2 === 0 ? -1 : 1) * 10 - 2,
                    bottom: 5 + Math.floor(index / 2) * 11,
                  }
                : { left: 3 + 4.5 + index * 13, top: 5 }
            }
          />
        ))}
      </SharedTooltipTrigger>
      <MenuPopup align="start" className="max-h-80 w-72">
        {subagents.map((thread) => {
          const title = formatSubagentDisplayTitle(thread.title);
          return (
            <MenuItem key={thread.id} onClick={() => props.onOpenThread(thread.id)}>
              <MenuItemLabel dir={textDirection(title)}>{title}</MenuItemLabel>
            </MenuItem>
          );
        })}
      </MenuPopup>
    </Menu>
  );
}
