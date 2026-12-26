import type {
  ThreadFamilyLine,
  ThreadFamilyMap,
} from "@t3tools/client-runtime/state/thread-family-map";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import {
  familyColorClassName,
  familyLabelClassName,
  familyLabelColor,
  SubagentDots,
  ThreadFamilyMarkButton,
  useHiddenForksLabel,
  type ThreadFamilyStyleProps,
} from "./ThreadFamilyMark";

/** How much of its colour a line keeps, nearest first; the rest is the surface behind it. */
const TONES = ["86%", "76%", "60%", "47%", "36%", "28%"] as const;
/** Lines get finer with every family further away. */
const STROKES = [2.25, 1.9, 1.6, 1.4] as const;
const FOCUS_STROKE = 3.75;
const GLIDE = "duration-500 ease-in-out motion-reduce:transition-none";
const LINE_HIT_WIDTH = 28;
const LABEL_LINE_HEIGHT = 16;

const lineInk = ({ tone }: ThreadFamilyLine) =>
  tone === 0
    ? `color-mix(in oklab, currentColor ${TONES[0]}, var(--foreground))`
    : `color-mix(in oklab, currentColor ${TONES[Math.min(tone, TONES.length - 1)]}, var(--family-surface))`;

const strokeOf = (distance: number) => STROKES[Math.min(distance, STROKES.length - 1)]!;

/** A family as straight lines: the open thread in the middle, its forks evenly to both sides. */
export function ThreadFamilyLines(props: ThreadFamilyStyleProps<ThreadFamilyMap>) {
  const { drawing, route } = props;
  return (
    <>
      {/* A new width redraws at once; only moving to another thread glides. */}
      <svg
        key={drawing.width}
        aria-hidden
        className="absolute inset-0 overflow-visible"
        width="100%"
        height="100%"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {drawing.links.map((link) => (
          <path
            key={link.rootThreadId}
            d={link.path}
            className={cn(
              "stroke-muted-foreground transition-opacity duration-200",
              route !== null &&
                !drawing.marks.some(
                  (line) =>
                    line.role === "focus" &&
                    line.thread.rootThreadId === link.rootThreadId &&
                    route.has(line.thread.id),
                )
                ? "opacity-15"
                : "opacity-70",
            )}
            strokeWidth={1.6}
            strokeDasharray="0.1 6"
          />
        ))}
        {drawing.marks.map((line) => {
          const open = line.tone === 0;
          return (
            <path
              key={line.thread.id}
              d={line.path}
              className={cn(
                "transition-[d,stroke,stroke-width,opacity]",
                GLIDE,
                familyColorClassName(props.colorOf(line.thread.id)),
                route !== null && !route.has(line.thread.id) && "opacity-20",
              )}
              style={{
                stroke: lineInk(line),
                strokeWidth: open ? FOCUS_STROKE : strokeOf(line.thread.distance),
                ...(open
                  ? {
                      filter:
                        "drop-shadow(0 0 7px color-mix(in oklab, currentColor 55%, transparent))",
                    }
                  : {}),
              }}
            />
          );
        })}
      </svg>
      {drawing.marks.map((line) => (
        <LineButton key={line.thread.id} {...props} line={line} />
      ))}
      {drawing.subagents.length > 0 ? (
        <SubagentDots
          subagents={drawing.subagents}
          placement="beside"
          x={drawing.focus.x}
          y={drawing.focus.bottom}
          currentThreadId={props.currentThreadId}
          className={familyColorClassName(props.colorOf(drawing.focus.thread.id))}
          onOpenThread={props.onOpenThread}
        />
      ) : null}
    </>
  );
}

function LineButton(
  props: ThreadFamilyStyleProps<ThreadFamilyMap> & { readonly line: ThreadFamilyLine },
) {
  const hiddenForksLabel = useHiddenForksLabel();
  const { drawing, line } = props;
  const { thread, label, hiddenForks } = line;
  const current = thread.id === props.currentThreadId;
  const hitWidth = line.role === "fork" ? Math.max(12, label.width + 7) : LINE_HIT_WIDTH;
  const left = line.x - hitWidth / 2;
  const labelLeft =
    label.side === "beside"
      ? line.x + 12
      : Math.max(0, Math.min(drawing.width - label.width, line.x - label.width / 2));
  const shown = label.shown || thread.id === props.pointedId;
  // A name with no room of its own is one line across its neighbours while pointed at.
  const width = label.shown ? label.width : 220;
  return (
    <ThreadFamilyMarkButton
      {...props}
      mark={line}
      style={{ left, top: line.top, width: hitWidth, height: line.bottom - line.top }}
    >
      {shown ? (
        <span
          className={cn(
            "absolute block leading-4",
            label.side === "beside" ? "text-start" : "text-center",
            familyLabelClassName(line, current),
          )}
          style={{
            left:
              (label.shown
                ? labelLeft
                : Math.max(0, Math.min(drawing.width - width, line.x - width / 2))) - left,
            width,
            color: familyLabelColor(line.tone),
            ...(label.side === "above"
              ? { top: -LABEL_LINE_HEIGHT - 6 }
              : label.side === "beside"
                ? { top: 5 }
                : { top: line.bottom - line.top + 9 }),
          }}
        >
          <span
            className="overflow-hidden [display:-webkit-box] [-webkit-box-orient:vertical] [overflow-wrap:anywhere]"
            style={{
              WebkitLineClamp: label.shown
                ? Math.max(1, label.lines - (hiddenForks > 0 && label.lines > 1 ? 1 : 0))
                : 1,
            }}
            dir={textDirection(thread.title)}
          >
            {thread.title}
          </span>
          {hiddenForks > 0 && line.role === "fork" && label.shown ? (
            <span className="block text-2xs text-muted-foreground">
              {hiddenForksLabel(hiddenForks)}
            </span>
          ) : null}
        </span>
      ) : null}
    </ThreadFamilyMarkButton>
  );
}
