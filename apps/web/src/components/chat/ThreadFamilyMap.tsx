import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  layoutThreadFamily,
  threadFamilyColor,
  threadFamilyRoute,
  type ThreadFamilyLine,
  type ThreadFamilyMap as FamilyMap,
} from "@t3tools/client-runtime/state/thread-family-map";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import type { OrchestrationV2ThreadFamilyActivity } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { part, plural, T, useGT, useLocale } from "gt-react";
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "~/projectIconColors";
import { textDirection } from "~/textDirection";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** Below the drawing, always in one place, so nothing opens over the lines. */
const DETAILS_HEIGHT = 56;
/** How much of its colour a line keeps, nearest first; the rest is the surface behind it. */
const TONES = ["86%", "76%", "60%", "47%", "36%", "28%"] as const;
const LABEL_TONES = ["100%", "86%", "72%", "66%", "60%", "56%"] as const;
/** Lines get finer with every family further away. */
const STROKES = [2.25, 1.9, 1.6, 1.4] as const;
const FOCUS_STROKE = 3.75;

const GLIDE = "duration-500 ease-in-out motion-reduce:transition-none";
const LINE_HIT_WIDTH = 28;
const LABEL_LINE_HEIGHT = 16;
const MAX_SUBAGENT_DOTS = 16;

const createDayFormat = (locale: string) => {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  return (epochSeconds: number) => format.format(epochSeconds * 1000);
};

const lineInk = ({ tone }: ThreadFamilyLine) =>
  tone === 0
    ? `color-mix(in oklab, currentColor ${TONES[0]}, var(--foreground))`
    : `color-mix(in oklab, currentColor ${TONES[Math.min(tone, TONES.length - 1)]}, var(--family-surface))`;

const strokeOf = (distance: number) => STROKES[Math.min(distance, STROKES.length - 1)]!;

function LineButton(props: {
  readonly line: ThreadFamilyLine;
  readonly current: boolean;
  readonly pointed: boolean;
  readonly faded: boolean;
  readonly mapWidth: number;
  readonly onPoint: (pointed: boolean) => void;
  readonly onOpen: () => void;
  readonly onPickColor: (event: MouseEvent<HTMLElement>) => void;
}) {
  const gt = useGT();
  const { line, current } = props;
  const { thread, label, hiddenForks } = line;
  const hitWidth = line.role === "fork" ? Math.max(12, label.width + 7) : LINE_HIT_WIDTH;
  const left = line.x - hitWidth / 2;
  const labelLeft =
    label.side === "beside"
      ? line.x + 12
      : Math.max(0, Math.min(props.mapWidth - label.width, line.x - label.width / 2));
  const shown = label.shown || props.pointed;
  const forks = gt`${plural({ hiddenForks }, { one: part`+${{ hiddenForks }} fork`, other: part`+${{ hiddenForks }} forks` })}`;
  // A name with no room of its own is one line across its neighbours while pointed at.
  const width = label.shown ? label.width : 220;
  return (
    <button
      type="button"
      aria-label={hiddenForks > 0 ? `${thread.title}, ${forks}` : thread.title}
      aria-current={current ? "page" : undefined}
      className={cn(
        "pointer-events-auto absolute cursor-pointer rounded-md outline-none transition-opacity duration-200 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 motion-reduce:transition-none",
        props.faded && "opacity-25",
      )}
      style={{ left, top: line.top, width: hitWidth, height: line.bottom - line.top }}
      onPointerEnter={() => props.onPoint(true)}
      onPointerLeave={() => props.onPoint(false)}
      onFocus={() => props.onPoint(true)}
      onBlur={() => props.onPoint(false)}
      onContextMenu={props.onPickColor}
      onClick={() => {
        if (!current) props.onOpen();
      }}
    >
      {shown ? (
        <span
          className={cn(
            "absolute block leading-4",
            label.side === "beside" ? "text-start" : "text-center",
            current ? "text-sm font-medium" : line.tone > 1 ? "text-2xs" : "text-xs",
          )}
          style={{
            left:
              (label.shown
                ? labelLeft
                : Math.max(0, Math.min(props.mapWidth - width, line.x - width / 2))) - left,
            width,
            color: `color-mix(in oklab, var(--foreground) ${LABEL_TONES[Math.min(line.tone, LABEL_TONES.length - 1)]}, var(--family-surface))`,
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
            <span className="block text-2xs text-muted-foreground">{forks}</span>
          ) : null}
        </span>
      ) : null}
    </button>
  );
}

/** The open thread's subagents, in even pairs beside the end of its line. */
function SubagentDots(props: {
  readonly map: FamilyMap;
  readonly currentThreadId: ThreadId;
  readonly className: string | undefined;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const { focus, subagents } = props.map;
  const count = subagents.length;
  const label = gt`${plural({ count }, { one: part`${{ count }} subagent`, other: part`${{ count }} subagents` })}`;
  const rows = Math.ceil(Math.min(count, MAX_SUBAGENT_DOTS) / 2);
  const height = rows * 11 + 6;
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
                style={{ left: focus.x - 17, top: focus.bottom - height, width: 34, height }}
              />
            }
          />
        }
      >
        {subagents.slice(0, MAX_SUBAGENT_DOTS).map((thread, index) => (
          <span
            key={thread.id}
            aria-hidden
            className={cn(
              "absolute size-1 rounded-full bg-current",
              thread.id === props.currentThreadId ? "ring-2 ring-current" : "opacity-55",
            )}
            style={{
              left: 17 + (index % 2 === 0 ? -1 : 1) * 10 - 2,
              bottom: 5 + Math.floor(index / 2) * 11,
            }}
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

function PointedDetails(props: {
  readonly line: ThreadFamilyLine;
  readonly family: OrchestrationV2ThreadFamilyActivity;
}) {
  const gt = useGT();
  const formatDay = createDayFormat(useLocale());
  const { thread, hiddenForks } = props.line;
  const { turnCount, startedAt, lastActiveAt } = thread;
  const titleOf = new Map(props.family.threads.map(({ id, title }) => [id, title]));
  const talk = new Map<ThreadId, number>();
  for (const { fromThreadId, toThreadId, count } of props.family.messages) {
    if (fromThreadId !== thread.id && toThreadId !== thread.id) continue;
    const other = fromThreadId === thread.id ? toThreadId : fromThreadId;
    talk.set(other, (talk.get(other) ?? 0) + count);
  }
  const [closest] = [...talk].sort((left, right) => right[1] - left[1]);
  const started = formatDay(startedAt);
  const ended = formatDay(lastActiveAt);
  const facts = [
    gt`${plural({ turnCount }, { one: part`${{ turnCount }} turn`, other: part`${{ turnCount }} turns` })}`,
    started === ended ? started : `${started} – ${ended}`,
    ...(closest === undefined
      ? []
      : [
          gt`${plural({ count: closest[1] }, { one: part`${{ count: closest[1] }} message`, other: part`${{ count: closest[1] }} messages` })} with ${{ title: titleOf.get(closest[0]) ?? "" }}`,
        ]),
    ...(hiddenForks > 0
      ? [
          gt`${plural({ hiddenForks }, { one: part`+${{ hiddenForks }} fork`, other: part`+${{ hiddenForks }} forks` })}`,
        ]
      : []),
  ];
  return (
    <>
      <span className="block truncate text-foreground" dir={textDirection(thread.title)}>
        {thread.title}
      </span>
      <span className="line-clamp-2">{facts.join(" · ")}</span>
    </>
  );
}

/**
 * A thread family top to bottom, with the open thread in the middle. Only its marks take the
 * pointer, so the chat behind stays usable.
 */
export function ThreadFamilyMap(props: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly colors: Readonly<Record<string, ProjectIconColor>>;
  /** How many families away to draw. */
  readonly maxDistance: number;
  readonly width: number;
  /** What the drawing sits on. Further lines sink into it. */
  readonly surface: "chat" | "dialog";
  readonly maxHeight?: number;
  readonly action?: ReactNode;
  readonly guide?: ReactNode;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onPickColor: (threadId: ThreadId, anchor: HTMLElement) => void;
}) {
  const gt = useGT();
  const [pointedId, setPointedId] = useState<ThreadId | null>(null);
  const map = layoutThreadFamily({
    family: props.family,
    currentThreadId: props.currentThreadId,
    width: props.width,
    maxDistance: props.maxDistance,
    maxHeight: (props.maxHeight ?? Number.POSITIVE_INFINITY) - DETAILS_HEIGHT,
  });
  if (map === null) return null;

  const pointed = map.lines.find((line) => line.thread.id === pointedId);
  const route =
    pointed === undefined ? null : threadFamilyRoute(map, props.family, pointed.thread.id);
  const colorClassOf = (threadId: ThreadId) => {
    const color = threadFamilyColor(props.family, props.colors, threadId);
    return color === undefined
      ? "text-[var(--app-theme-accent,var(--primary))]"
      : projectIconColorClassName(color);
  };
  return (
    <div
      role="group"
      aria-label={gt`Thread family`}
      className="pointer-events-none relative select-none"
      data-thread-family-map
      style={
        {
          width: props.width,
          height: map.height + DETAILS_HEIGHT,
          "--family-surface": props.surface === "chat" ? "var(--background)" : "var(--popover)",
        } as CSSProperties
      }
    >
      {props.action === undefined ? null : (
        <div className="pointer-events-auto absolute end-0 -top-7 flex gap-0.5">{props.action}</div>
      )}
      {/* A new width redraws at once; only moving to another thread glides. */}
      <svg
        key={props.width}
        aria-hidden
        className="absolute inset-0 overflow-visible"
        width="100%"
        height="100%"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {map.links.map((link) => (
          <path
            key={link.rootThreadId}
            d={link.path}
            className={cn(
              "stroke-muted-foreground transition-opacity duration-200",
              route !== null &&
                !map.lines.some(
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
        {map.lines.map((line) => {
          const open = line.tone === 0;
          return (
            <path
              key={line.thread.id}
              d={line.path}
              className={cn(
                "transition-[d,stroke,stroke-width,opacity]",
                GLIDE,
                colorClassOf(line.thread.id),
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
      {map.lines.map((line) => (
        <LineButton
          key={line.thread.id}
          line={line}
          current={line.thread.id === props.currentThreadId}
          pointed={line.thread.id === pointedId}
          faded={route !== null && !route.has(line.thread.id)}
          mapWidth={props.width}
          onPoint={(on) =>
            setPointedId((active) =>
              on ? line.thread.id : active === line.thread.id ? null : active,
            )
          }
          onOpen={() => props.onOpenThread(line.thread.id)}
          onPickColor={(event) => {
            event.preventDefault();
            event.stopPropagation();
            props.onPickColor(line.thread.id, event.currentTarget);
          }}
        />
      ))}
      {map.subagents.length > 0 ? (
        <SubagentDots
          map={map}
          currentThreadId={props.currentThreadId}
          className={colorClassOf(map.focus.thread.id)}
          onOpenThread={props.onOpenThread}
        />
      ) : null}
      <div
        className="absolute inset-x-0 bottom-0 text-center text-xs leading-4 text-muted-foreground"
        style={{ height: DETAILS_HEIGHT - 10 }}
      >
        {pointed !== undefined ? (
          <PointedDetails line={pointed} family={props.family} />
        ) : map.hiddenFamilies > 0 ? (
          <T>Open the large view for the rest</T>
        ) : (
          props.guide
        )}
      </div>
    </div>
  );
}
