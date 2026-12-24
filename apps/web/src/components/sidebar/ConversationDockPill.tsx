import {
  AlarmClockIcon,
  AlarmClockOffIcon,
  ArrowDownToLineIcon,
  SquarePenIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { T, useGT } from "gt-react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";

import { cn } from "~/lib/utils";
import { ProjectFavicon, type ProjectFaviconProject } from "../ProjectFavicon";
import { ThreadHoverCardTrigger } from "../ThreadHoverCard";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { DockStep } from "./conversationDockOrder";

// Pills own their look. Thread state and handlers come from SidebarThreadRow and
// SidebarDraftBlock, so a pill never derives row data of its own.
const pillSurfaceClassName =
  "group/sidebar-row relative w-full cursor-pointer overflow-hidden rounded-md text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const pillActionClassName =
  "pointer-events-none absolute inset-y-0 right-1 my-auto inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius) bg-transparent p-0 text-xs text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:opacity-100";
// The action appears over the pill's end, so a pill at rest is no wider than its contents.
const pillContentClassName = "flex h-full min-w-0 flex-1 items-center gap-1.5 ps-1.5 pe-2.5";

type ConversationDockPillAction = "settle" | "unsettle" | "unsnooze";

interface ConversationDockThreadPillProps {
  readonly threadKey: string;
  readonly attachRow: (row: HTMLElement | null) => (() => void) | undefined;
  readonly label: string;
  readonly ariaCurrent: "page" | undefined;
  readonly regeneratingTitle: boolean;
  readonly isActive: boolean;
  readonly isSelected: boolean;
  readonly isSwept: boolean;
  readonly isDragging: boolean;
  readonly isFileDragOver: boolean;
  readonly recedes: boolean;
  readonly settled: boolean;
  readonly isWoke: boolean;
  readonly project: ProjectFaviconProject | null;
  readonly status: { readonly label: string; readonly className: string } | null;
  readonly snoozeWakeLabel: ReactNode;
  /** Null when the thread's environment cannot run the action. */
  readonly action: ConversationDockPillAction | null;
  readonly title: ReactNode;
  readonly draftIndicator: ReactNode;
  readonly pinIndicator: ReactNode;
  readonly dropBadge: ReactNode;
  readonly jumpBadge: ReactNode;
  readonly details: ReactNode;
  readonly onClick: (event: ReactMouseEvent) => void;
  readonly onDoubleClick: (event: ReactMouseEvent) => void;
  readonly onKeyDown: (event: ReactKeyboardEvent) => void;
  readonly onContextMenu: (event: ReactMouseEvent) => void;
  readonly onAction: (event: ReactMouseEvent) => void;
  readonly onActionPointerDown: (event: ReactPointerEvent) => void;
  readonly onAcknowledgeWoke: (event: ReactMouseEvent) => void;
}

/** One chat in the conversation dock. The caller supplies the sortable list item around it. */
export function ConversationDockThreadPill({
  attachRow,
  ...props
}: ConversationDockThreadPillProps) {
  const gt = useGT();
  const showsAction = props.action !== null && !props.isDragging && !props.isSwept;
  return (
    <ThreadHoverCardTrigger
      card={props.details}
      disabled={props.isDragging}
      side="top"
      sideOffset={12}
      render={
        <div
          ref={attachRow}
          role="button"
          tabIndex={0}
          aria-label={props.label}
          aria-current={props.ariaCurrent}
          data-testid="conversation-dock-row"
          data-conversation-dock-row={props.threadKey}
          aria-busy={props.regeneratingTitle || undefined}
          className={cn(
            pillSurfaceClassName,
            "flex h-[var(--conversation-dock-row-height,2.25rem)] items-center",
            props.isActive
              ? "bg-sidebar-row-active text-sidebar-foreground"
              : props.isSelected || props.isSwept
                ? "bg-sidebar-row-selected text-sidebar-foreground"
                : props.recedes
                  ? "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  : "bg-transparent text-sidebar-foreground hover:bg-sidebar-row-hover",
            props.isFileDragOver && "ring-1 ring-inset ring-primary/70",
            props.isFileDragOver && !props.isActive && !props.isSelected && "bg-sidebar-row-hover",
            props.isDragging &&
              "bg-sidebar bg-linear-to-b from-sidebar-row-active to-sidebar-row-active text-sidebar-foreground opacity-100 shadow-lg",
          )}
          onClick={props.onClick}
          onDoubleClick={props.onDoubleClick}
          onKeyDown={props.onKeyDown}
          onContextMenu={props.onContextMenu}
        />
      }
    >
      <span data-dock-pill-content="" className={pillContentClassName}>
        <span
          className={cn(
            "flex shrink-0 items-center transition-opacity",
            (!props.isActive || props.settled) &&
              "opacity-80 grayscale group-focus-within/sidebar-row:opacity-100 group-focus-within/sidebar-row:grayscale-0 group-hover/sidebar-row:opacity-100 group-hover/sidebar-row:grayscale-0",
          )}
        >
          {props.project ? <ProjectFavicon project={props.project} className="size-4" /> : null}
        </span>
        {props.draftIndicator}
        {props.pinIndicator}
        {props.title}
        {props.status ? (
          <span
            role="status"
            aria-label={props.status.label}
            className={cn("flex shrink-0", props.status.className)}
          >
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
          </span>
        ) : null}
        {props.regeneratingTitle ? (
          <span role="status" className="sr-only">
            <T>Regenerating title</T>
          </span>
        ) : null}
        {props.isDragging ? (
          props.dropBadge
        ) : props.isSwept ? null : props.snoozeWakeLabel !== null ? (
          <span className="shrink-0 text-xs text-info-foreground tabular-nums">
            {props.snoozeWakeLabel}
          </span>
        ) : props.isWoke ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Dismiss Woke notification`}
                  onClick={props.onAcknowledgeWoke}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm text-xs font-medium text-warning-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <AlarmClockIcon aria-hidden className="size-3" />
                  <span role="status">
                    {gt({ context: "thread status: woke from snooze" })`Woke`}
                  </span>
                </button>
              }
            />
            <TooltipPopup side="top">
              <T>Dismiss Woke notification</T>
            </TooltipPopup>
          </Tooltip>
        ) : null}
      </span>
      {!showsAction ? null : props.action === "unsnooze" ? (
        <button
          type="button"
          data-dock-pill-action=""
          aria-label={gt`Wake thread now`}
          onClick={props.onAction}
          onPointerDown={props.onActionPointerDown}
          className={pillActionClassName}
        >
          <AlarmClockOffIcon className="size-3.5" />
        </button>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-dock-pill-action=""
                aria-label={props.action === "unsettle" ? gt`Move to Working` : gt`Move to Settled`}
                onClick={props.onAction}
                onPointerDown={props.onActionPointerDown}
                className={pillActionClassName}
              />
            }
          >
            {props.action === "unsettle" ? (
              <Undo2Icon className="size-3.5" />
            ) : (
              <ArrowDownToLineIcon aria-hidden className="size-3.5" />
            )}
          </TooltipTrigger>
          <TooltipPopup side="top">
            {props.action === "unsettle" ? gt`Move to Working` : gt`Move to Settled`}
          </TooltipPopup>
        </Tooltip>
      )}
      {props.isSwept ? (
        // Over the title, so sweeping does not resize the pills under the pointer.
        <span className="absolute inset-y-0 right-1 flex items-center rounded-(--control-radius) bg-sidebar-row-selected">
          {props.dropBadge}
        </span>
      ) : null}
      {props.jumpBadge}
    </ThreadHoverCardTrigger>
  );
}

/** An unsent draft in the dock's Working view. */
export function ConversationDockDraftPill(props: {
  readonly draftId: string;
  readonly step: DockStep | undefined;
  readonly heat: number | undefined;
  readonly jumpBadge: ReactNode;
  readonly preview: string;
  readonly label: string;
  readonly ariaCurrent: "page" | undefined;
  readonly isActive: boolean;
  readonly project: ProjectFaviconProject | null;
  readonly onActivate: () => void;
  readonly onKeyDown: (event: ReactKeyboardEvent) => void;
  readonly onContextMenu: (event: ReactMouseEvent) => void;
  readonly onDiscard: (event: ReactMouseEvent) => void;
}) {
  const gt = useGT();
  return (
    <li
      data-thread-item
      data-dock-step={props.step}
      data-dock-heat={props.heat}
      className="list-none"
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={props.label}
        aria-current={props.ariaCurrent}
        data-testid="sidebar-draft-row"
        data-conversation-dock-row={`draft:${props.draftId}`}
        className={cn(
          pillSurfaceClassName,
          "flex h-[var(--conversation-dock-row-height,2.25rem)] items-center text-sidebar-foreground",
          props.isActive ? "bg-sidebar-row-active" : "hover:bg-sidebar-row-hover",
        )}
        onClick={props.onActivate}
        onContextMenu={props.onContextMenu}
        onKeyDown={props.onKeyDown}
      >
        <span className="sr-only">{props.preview}</span>
        <span data-dock-pill-content="" className={pillContentClassName}>
          {props.project ? (
            <ProjectFavicon project={props.project} className="size-4 shrink-0" />
          ) : null}
          <SquarePenIcon aria-hidden className="size-3 shrink-0 text-warning-foreground" />
          <span className="min-w-0 truncate text-sm font-medium text-secondary-label">
            {props.preview}
          </span>
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                data-dock-pill-action=""
                aria-label={gt`Discard draft`}
                onClick={props.onDiscard}
                className={pillActionClassName}
              >
                <XIcon className="size-3.5" />
              </button>
            }
          />
          <TooltipPopup side="top">
            <T>Discard draft</T>
          </TooltipPopup>
        </Tooltip>
        {props.jumpBadge}
      </div>
    </li>
  );
}
