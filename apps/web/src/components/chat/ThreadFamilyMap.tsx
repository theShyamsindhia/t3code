import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { layoutLiquidThreadFamily } from "@t3tools/client-runtime/state/thread-family-liquid";
import {
  layoutThreadFamily,
  threadFamilyColor,
  threadFamilyRoute,
  type ThreadFamilyMark,
} from "@t3tools/client-runtime/state/thread-family-map";
import type { OrchestrationV2ThreadFamilyActivity } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import type { ThreadFamilyStyle } from "@t3tools/contracts/settings";
import { part, plural, T, useGT, useLocale } from "gt-react";
import { useState, type CSSProperties, type ReactNode } from "react";

import { textDirection } from "~/textDirection";
import { ThreadFamilyLines } from "./ThreadFamilyLines";
import { ThreadFamilyLiquid } from "./ThreadFamilyLiquid";
import { useHiddenForksLabel } from "./ThreadFamilyMark";

/** Below the drawing, always in one place, so nothing opens over it. */
const DETAILS_HEIGHT = 56;

const createDayFormat = (locale: string) => {
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  return (epochSeconds: number) => format.format(epochSeconds * 1000);
};

function PointedDetails(props: {
  readonly mark: ThreadFamilyMark;
  readonly family: OrchestrationV2ThreadFamilyActivity;
}) {
  const gt = useGT();
  const hiddenForksLabel = useHiddenForksLabel();
  const formatDay = createDayFormat(useLocale());
  const { thread, hiddenForks } = props.mark;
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
    ...(hiddenForks > 0 ? [hiddenForksLabel(hiddenForks)] : []),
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
 * A thread family top to bottom, with the open thread in the middle, in the chosen style. Only its
 * marks take the pointer, so the chat behind stays usable.
 */
export function ThreadFamilyMap(props: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly style: ThreadFamilyStyle;
  readonly colors: Readonly<Record<string, ProjectIconColor>>;
  /** How many families away to draw. */
  readonly maxDistance: number;
  readonly width: number;
  /** What the drawing sits on. Further threads sink into it. */
  readonly surface: "chat" | "dialog";
  readonly maxHeight?: number;
  readonly action?: ReactNode;
  readonly guide?: ReactNode;
  readonly onOpenThread: (threadId: ThreadId) => void;
  readonly onPickColor: (threadId: ThreadId, anchor: HTMLElement) => void;
}) {
  const gt = useGT();
  const { family, colors } = props;
  const [pointedId, setPointedId] = useState<ThreadId | null>(null);
  const [liquidUnavailable, setLiquidUnavailable] = useState(false);
  const request = {
    family,
    currentThreadId: props.currentThreadId,
    width: props.width,
    maxDistance: props.maxDistance,
    maxHeight: (props.maxHeight ?? Number.POSITIVE_INFINITY) - DETAILS_HEIGHT,
  };
  const liquid =
    props.style === "liquid" && !liquidUnavailable ? layoutLiquidThreadFamily(request) : null;
  // Lines need the least room and no graphics chip, so they stand in for the other styles.
  const lines = liquid === null ? layoutThreadFamily(request) : null;
  const drawing = liquid ?? lines;
  if (drawing === null) return null;

  const pointed = drawing.marks.find((mark) => mark.thread.id === pointedId);
  const shared = {
    surface: props.surface,
    currentThreadId: props.currentThreadId,
    pointedId,
    route:
      pointed === undefined ? null : threadFamilyRoute(drawing.marks, family, pointed.thread.id),
    colorOf: (threadId: ThreadId) => threadFamilyColor(family, colors, threadId),
    onPoint: (threadId: ThreadId, on: boolean) =>
      setPointedId((active) => (on ? threadId : active === threadId ? null : active)),
    onOpenThread: props.onOpenThread,
    onPickColor: props.onPickColor,
  };
  return (
    <div
      role="group"
      aria-label={gt`Thread family`}
      className="pointer-events-none relative select-none"
      data-thread-family-map={liquid === null ? "lines" : "liquid"}
      style={
        {
          width: props.width,
          height: drawing.height + DETAILS_HEIGHT,
          "--family-surface": props.surface === "chat" ? "var(--background)" : "var(--popover)",
        } as CSSProperties
      }
    >
      {props.action === undefined ? null : (
        <div className="pointer-events-auto absolute end-0 -top-7 flex gap-0.5">{props.action}</div>
      )}
      {liquid === null ? null : (
        <ThreadFamilyLiquid
          {...shared}
          drawing={liquid}
          onUnavailable={() => setLiquidUnavailable(true)}
        />
      )}
      {lines === null ? null : <ThreadFamilyLines {...shared} drawing={lines} />}
      <div
        className="absolute inset-x-0 bottom-0 text-center text-xs leading-4 text-muted-foreground"
        style={{ height: DETAILS_HEIGHT - 10 }}
      >
        {pointed !== undefined ? (
          <PointedDetails mark={pointed} family={family} />
        ) : drawing.hiddenFamilies > 0 ? (
          <T>Open the large view for the rest</T>
        ) : (
          props.guide
        )}
      </div>
    </div>
  );
}
