import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  layoutThreadFamily,
  type ThreadFamilyStream,
  type ThreadFamilySubagents,
} from "@t3tools/client-runtime/state/thread-family-map";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import type { OrchestrationV2ThreadFamilyActivityThread } from "@t3tools/contracts/orchestrationV2";
import { part, plural, T, useGT, useLocale } from "gt-react";
import { useState, type CSSProperties, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const LABEL_FONT_SIZE = 12;
const LABEL_MAX_WIDTH = 232;
let labelContext: CanvasRenderingContext2D | null | undefined;

function createLabelMeasure(availableWidth: number) {
  labelContext ??= document.createElement("canvas").getContext("2d");
  const context = labelContext;
  const maxWidth = Math.min(LABEL_MAX_WIDTH, availableWidth * 0.62);
  if (!context) return () => maxWidth;
  // The open thread's name is semibold; measuring them all that way keeps rows put as you switch.
  context.font = `600 ${LABEL_FONT_SIZE}px ${getComputedStyle(document.body).fontFamily}`;
  return (title: string) => Math.min(maxWidth, Math.ceil(context.measureText(title).width) + 2);
}

const createDayFormat = (locale: string) => {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  return (epochSeconds: number) => format.format(epochSeconds * 1000);
};

const HIT_PADDING = 6;
const STREAM_HIT_TOP = 27;
const STREAM_HIT_HEIGHT = 40;

function StreamTooltip(props: {
  readonly stream: ThreadFamilyStream;
  readonly formatDay: (epochSeconds: number) => string;
}) {
  const gt = useGT();
  const { thread, parent, turnCount, lastActiveAt } = props.stream;
  const turns = gt`${plural({ turnCount }, { one: part`${{ turnCount }} turn`, other: part`${{ turnCount }} turns` })}`;
  const started = props.formatDay(thread.startedAt);
  const ended = props.formatDay(lastActiveAt);
  return (
    <>
      <span className="block font-medium" dir={textDirection(thread.title)}>
        {thread.title}
      </span>
      <span className="block text-muted-foreground">
        {turns} · {started === ended ? started : `${started} – ${ended}`}
      </span>
      {parent === null ? null : (
        <span className="block text-muted-foreground">
          {thread.forkedAtTurn === null
            ? gt`Forked from ${{ title: parent.title }}`
            : gt`Forked from turn ${{ turn: thread.forkedAtTurn }} of ${{ title: parent.title }}`}
        </span>
      )}
    </>
  );
}

function SubagentsButton(props: {
  readonly group: ThreadFamilySubagents;
  readonly currentThreadId: ThreadId;
  readonly formatDay: (epochSeconds: number) => string;
  readonly onHover: (hovered: boolean) => void;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const { group } = props;
  const [only] = group.threads;
  const count = group.threads.length;
  const title =
    count === 1 && only !== undefined
      ? formatSubagentDisplayTitle(only.title)
      : gt`${plural({ count }, { one: part`${{ count }} subagent`, other: part`${{ count }} subagents` })}`;
  const from = props.formatDay(group.threads[0]!.startedAt);
  const to = props.formatDay(group.threads.at(-1)!.startedAt);
  const label = (
    <>
      <span className="block font-medium" dir={textDirection(title)}>
        {title}
      </span>
      <span className="block text-muted-foreground">{from === to ? from : `${from} – ${to}`}</span>
    </>
  );
  const button = (
    <button
      type="button"
      aria-label={title}
      aria-current={
        group.threads.some((thread) => thread.id === props.currentThreadId) ? "page" : undefined
      }
      className="pointer-events-auto absolute cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      style={{
        left: group.x - 9,
        top: group.y - group.radius - 7,
        width: 18,
        height: group.radius * 2 + 11,
      }}
      onPointerEnter={() => props.onHover(true)}
      onPointerLeave={() => props.onHover(false)}
      onFocus={() => props.onHover(true)}
      onBlur={() => props.onHover(false)}
      onClick={count === 1 && only !== undefined ? () => props.onOpenThread(only.id) : undefined}
    />
  );
  if (count === 1) return <SharedTooltipTrigger render={button} label={label} side="bottom" />;
  return (
    <Menu>
      <SharedTooltipTrigger render={<MenuTrigger render={button} />} label={label} side="bottom" />
      <MenuPopup align="start" className="max-h-80 w-72">
        {group.threads.map((thread) => {
          const agentTitle = formatSubagentDisplayTitle(thread.title);
          return (
            <MenuItem key={thread.id} onClick={() => props.onOpenThread(thread.id)}>
              <MenuItemLabel dir={textDirection(agentTitle)}>{agentTitle}</MenuItemLabel>
            </MenuItem>
          );
        })}
      </MenuPopup>
    </Menu>
  );
}

/** A thread family through time. Only its marks take the pointer, so the chat behind stays usable. */
export function ThreadFamilyMap(props: {
  readonly threads: ReadonlyArray<OrchestrationV2ThreadFamilyActivityThread>;
  readonly currentThreadId: ThreadId;
  readonly nowSeconds: number;
  readonly width: number;
  /** What the drawing sits on, for the parts that cut through it. */
  readonly surface: "chat" | "dialog";
  /** Leaves a family that needs more than this undrawn. */
  readonly maxHeight?: number;
  readonly action?: ReactNode;
  readonly onOpenThread: (threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [hovered, setHovered] = useState<string | null>(null);
  const formatDay = createDayFormat(locale);
  const map = layoutThreadFamily({
    threads: props.threads,
    nowSeconds: props.nowSeconds,
    width: props.width,
    measureLabel: createLabelMeasure(props.width),
    formatDay,
  });
  if (props.maxHeight !== undefined && map.height > props.maxHeight) return null;

  const fillOf = (key: string, current: boolean) =>
    current
      ? "var(--family-ink)"
      : hovered === key
        ? "color-mix(in oklab, var(--family-ink) 78%, var(--foreground))"
        : "color-mix(in oklab, color-mix(in oklab, var(--family-ink) 60%, var(--muted-foreground)) 72%, var(--family-surface))";
  const hover = (key: string) => (on: boolean) =>
    setHovered((active) => (on ? key : active === key ? null : active));
  const subagentKey = (group: ThreadFamilySubagents) => `agents:${group.threads[0]!.id}`;
  const isCurrent = (threads: ReadonlyArray<{ readonly id: ThreadId }>) =>
    threads.some((thread) => thread.id === props.currentThreadId);

  return (
    <div
      role="group"
      aria-label={gt`Thread family`}
      className="pointer-events-none relative select-none"
      data-thread-family-map
      style={
        {
          width: props.width,
          height: map.height,
          "--family-ink": "var(--app-theme-accent, var(--primary))",
          "--family-surface": props.surface === "chat" ? "var(--background)" : "var(--popover)",
        } as CSSProperties
      }
    >
      {props.action === undefined ? null : (
        <div className="pointer-events-auto absolute end-0 -top-7">{props.action}</div>
      )}
      <svg aria-hidden className="absolute inset-0 overflow-visible" width="100%" height="100%">
        {[...map.ticks.map((tick) => tick.x), map.nowX].map((x) => (
          <line key={x} x1={x} x2={x} y1={0} y2={map.axisY} className="stroke-border/60" />
        ))}
        {map.subagents.map((group) => {
          const key = subagentKey(group);
          const color = fillOf(key, isCurrent(group.threads));
          return (
            <g key={key}>
              <path d={group.stem} fill="none" strokeWidth={1.4} style={{ stroke: color }} />
              <path d={group.outline} style={{ fill: color }} />
            </g>
          );
        })}
        {map.streams.map((stream) => {
          const color = fillOf(stream.thread.id, stream.thread.id === props.currentThreadId);
          return (
            <g key={stream.thread.id}>
              {stream.stem === null ? null : (
                <path
                  d={stream.stem.path}
                  fill="none"
                  strokeWidth={2}
                  strokeLinecap="round"
                  style={{ stroke: color }}
                />
              )}
              <path d={stream.outline} style={{ fill: color }} />
            </g>
          );
        })}
        {map.streams.map((stream) =>
          stream.stem === null ? null : (
            <circle
              key={stream.thread.id}
              cx={stream.stem.x}
              cy={stream.stem.y}
              r={2.6}
              style={{ fill: "var(--family-surface)" }}
            />
          ),
        )}
      </svg>
      {map.streams.map((stream) => {
        const { thread, label, startX, endX, y } = stream;
        const current = thread.id === props.currentThreadId;
        const left = Math.min(label.x, startX) - HIT_PADDING;
        const right = Math.max(label.x + label.width, endX) + HIT_PADDING;
        return (
          <SharedTooltipTrigger
            key={thread.id}
            side="top"
            label={<StreamTooltip stream={stream} formatDay={formatDay} />}
            render={
              <button
                type="button"
                aria-current={current ? "page" : undefined}
                className="pointer-events-auto absolute cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                style={{
                  left,
                  top: y - STREAM_HIT_TOP,
                  width: right - left,
                  height: STREAM_HIT_HEIGHT,
                }}
                onPointerEnter={() => hover(thread.id)(true)}
                onPointerLeave={() => hover(thread.id)(false)}
                onFocus={() => hover(thread.id)(true)}
                onBlur={() => hover(thread.id)(false)}
                onClick={() => {
                  if (!current) props.onOpenThread(thread.id);
                }}
              />
            }
          >
            <span
              className={cn(
                "absolute top-0 truncate text-start text-xs leading-4 [-webkit-text-stroke:4px_var(--family-surface)] [paint-order:stroke_fill]",
                current ? "font-semibold text-foreground" : "text-foreground/80",
              )}
              style={{ left: label.x - left, width: label.width }}
              dir={textDirection(thread.title)}
            >
              {thread.title}
            </span>
          </SharedTooltipTrigger>
        );
      })}
      {map.subagents.map((group) => (
        <SubagentsButton
          key={subagentKey(group)}
          group={group}
          currentThreadId={props.currentThreadId}
          formatDay={formatDay}
          onHover={hover(subagentKey(group))}
          onOpenThread={props.onOpenThread}
        />
      ))}
      <div aria-hidden className="absolute inset-x-0 text-2xs text-muted-foreground">
        {map.ticks.map((tick) => (
          <span
            key={tick.x}
            className={cn(
              "absolute whitespace-nowrap",
              tick.x < 24 ? "translate-x-0" : "-translate-x-1/2",
            )}
            style={{ left: tick.x < 24 ? 0 : tick.x, top: map.axisY + 5 }}
          >
            {tick.label}
          </span>
        ))}
        <span
          className="absolute -translate-x-full whitespace-nowrap"
          style={{ left: map.nowX + 6, top: map.axisY + 5 }}
        >
          <T context="the present moment, at the end of a timeline">Now</T>
        </span>
      </div>
    </div>
  );
}
