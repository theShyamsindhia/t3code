import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamilyActivity,
  OrchestrationV2ThreadFamilyMember as Member,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";

import {
  indexFamilies,
  shapeFamily,
  type FamilyShape,
  type ThreadFamilyDrawing,
  type ThreadFamilyMark,
} from "./threadFamilyShape.ts";

export type { ThreadFamilyDrawing, ThreadFamilyMark } from "./threadFamilyShape.ts";

const EDGE = 3;
/** Between neighbouring lines while their names fit under them. */
const WIDE_GAP = 92;
const NAMED_GAP = 62;
const MIN_NAMED_GAP = 70;
/** Between lines too close for names, which then show only when pointed at. */
const NARROW_GAP = 44;
const MIN_NARROW_GAP = 26;
const NAMED_WIDTH = 560;
const CORNER = 15;
/** Each family further away is drawn a little smaller. */
const RECESSION = 0.9;

const ANCESTOR_HEIGHT = 60;
const ANCESTOR_LABEL_HEIGHT = 22;
const FORK_STEP = 36;
const FORK_TAIL = 92;
const FOCUS_LENGTHS = [216, 150, 112, 96] as const;
const LABEL_OFFSET = 9;
const FOCUS_LABEL_HEIGHT = 32;
const FORK_LABEL_HEIGHT = 68;
const HIDDEN_LABEL_HEIGHT = 26;
const LINK_HEIGHT = 30;
const SPLIT_LINK_HEIGHT = 42;
const MIN_FAMILY_WIDTH = 88;
const MAX_FAMILY_WIDTH = 190;

const MAX_TONE = 5;
const MAX_FOCUS_CANDIDATES = 4;

export interface ThreadFamilyLine extends ThreadFamilyMark {
  /** Open SVG path. Every one has the same commands, so a line can move into another's place. */
  readonly path: string;
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
  readonly label: {
    readonly side: "above" | "beside" | "below";
    readonly width: number;
    readonly lines: number;
    /** False where neighbours are too close for it. */
    readonly shown: boolean;
  };
}

/** From the bottom of one family to the family its threads exchanged messages with. */
export interface ThreadFamilyLink {
  readonly rootThreadId: ThreadId;
  readonly distance: number;
  readonly path: string;
}

export interface ThreadFamilyMap extends ThreadFamilyDrawing<ThreadFamilyLine> {
  readonly links: ReadonlyArray<ThreadFamilyLink>;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** Down from `y0`, or out of another line at `fromX` through two round corners. */
function linePath(x: number, y0: number, y1: number, fromX = x, corner = 0): string {
  const side = Math.sign(x - fromX);
  const at = (px: number, py: number) => `${round(px)},${round(py)}`;
  return [
    `M${at(fromX, y0 - corner)}`,
    `Q${at(fromX, y0)} ${at(fromX + side * corner, y0)}`,
    `L${at(x - side * corner, y0)}`,
    `Q${at(x, y0)} ${at(x, y0 + corner)}`,
    `L${at(x, y1)}`,
  ].join("");
}

function layoutAt(input: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly width: number;
  readonly maxDistance: number;
  readonly stretch: number;
}): ThreadFamilyMap | null {
  const index = indexFamilies(input.family, input.currentThreadId);
  if (index === null) return null;
  const { byId, focus, families, subagents } = index;

  const lines: ThreadFamilyLine[] = [];
  const links: ThreadFamilyLink[] = [];
  const reached = new Set<ThreadId>([focus.rootThreadId]);
  let hiddenFamilies = 0;
  let height = 0;
  const named = input.width >= NAMED_WIDTH;

  const drawFamily = (family: {
    /** Threads that could be the middle line, the best first. */
    readonly candidates: ReadonlyArray<Member>;
    readonly talkedWith: ReadonlyMap<ThreadId, number>;
    readonly distance: number;
    readonly x: number;
    readonly top: number;
    readonly width: number;
    /** Set where families sit side by side and their names share the width. */
    readonly labelWidth: number | null;
  }) => {
    const { distance, x } = family;
    const scale = RECESSION ** distance;
    const minGap = (named ? MIN_NAMED_GAP : MIN_NARROW_GAP) * scale;
    const maxLanes = Math.max(1, Math.floor((family.width / minGap - 1) / 2));
    const foldedBy = (shape: FamilyShape) =>
      [...shape.hiddenForks.values()].reduce((sum, count) => sum + count, 0);
    // The one that shows most of its family makes the clearest middle.
    const shape = family.candidates
      .slice(0, MAX_FOCUS_CANDIDATES)
      .map((candidate) =>
        shapeFamily(families.get(candidate.rootThreadId) ?? [candidate], candidate, {
          maxForksEachSide: maxLanes,
          even: true,
        }),
      )
      .reduce((best, next) => (foldedBy(next) < foldedBy(best) ? next : best));
    const widestGap = family.width / (shape.forksEachSide * 2 + 1);
    const showsNames = widestGap >= NAMED_GAP * scale;
    const gap = Math.min(widestGap, (showsNames ? WIDE_GAP : NARROW_GAP) * scale);
    const corner = Math.min(CORNER, gap / 2);
    const last = shape.spine.length - 1;
    const spineTop = family.top + (last > 0 ? ANCESTOR_LABEL_HEIGHT : 0);
    const focusTop = spineTop + last * ANCESTOR_HEIGHT;
    const deepest = Math.max(
      0,
      ...[...shape.branches.values()].map(
        ({ depth, spineIndex }) => depth * FORK_STEP - (last - spineIndex) * ANCESTOR_HEIGHT,
      ),
    );
    const length = FOCUS_LENGTHS[Math.min(distance, FOCUS_LENGTHS.length - 1)]!;
    const forksEnd =
      focusTop + Math.max(length * input.stretch, deepest + FORK_STEP + FORK_TAIL * input.stretch);
    const labelRoom = showsNames ? FORK_LABEL_HEIGHT : HIDDEN_LABEL_HEIGHT;
    const end = forksEnd + (shape.branches.size > 0 ? labelRoom : 0);
    const hiddenForksOf = (id: ThreadId) => shape.hiddenForks.get(id) ?? 0;

    const turnOff = new Map<ThreadId, number>();
    for (const [place, thread] of shape.spine.entries()) {
      const isFocus = place === last;
      const top = spineTop + place * ANCESTOR_HEIGHT + (place > 0 ? 3 : 0);
      const bottom = isFocus ? end : spineTop + (place + 1) * ANCESTOR_HEIGHT - 3;
      turnOff.set(thread.id, spineTop + place * ANCESTOR_HEIGHT + (isFocus ? 30 : 40));
      lines.push({
        thread,
        role: isFocus ? "focus" : "ancestor",
        tone:
          distance === 0
            ? isFocus
              ? 0
              : 1
            : distance + (family.talkedWith.has(thread.id) ? 1 : 2),
        path: linePath(x, top, bottom),
        x,
        top,
        bottom,
        label: isFocus
          ? {
              side: "below",
              width: Math.min(family.labelWidth ?? 320, family.width),
              lines: family.labelWidth === null ? 1 : 2,
              shown: true,
            }
          : place === 0
            ? { side: "above", width: Math.min(260, family.width), lines: 1, shown: true }
            : {
                side: "beside",
                width: Math.min(170, family.width / 2 - 14),
                lines: 1,
                shown: true,
              },
        hiddenForks: hiddenForksOf(thread.id),
      });
    }
    for (const [id, branch] of shape.branches) {
      const parent = shape.branches.get(branch.parentId);
      const lineX = x + branch.lane * gap;
      const y = turnOff.get(branch.parentId)!;
      turnOff.set(id, y + FORK_STEP);
      const talked = family.talkedWith.has(id) ? 1 : 0;
      lines.push({
        thread: byId.get(id)!,
        role: "fork",
        tone: Math.min(
          MAX_TONE,
          distance === 0
            ? 1 + Math.min(2, branch.depth)
            : distance + 2 + Math.min(1, branch.depth) - talked,
        ),
        path: linePath(lineX, y, forksEnd, x + (parent?.lane ?? 0) * gap, corner),
        x: lineX,
        top: y,
        bottom: forksEnd,
        label: { side: "below", width: gap - 7, lines: 4, shown: showsNames },
        hiddenForks: hiddenForksOf(id),
      });
    }

    const foot = end + LABEL_OFFSET + (family.labelWidth === null ? 20 : FOCUS_LABEL_HEIGHT);
    height = Math.max(height, foot);
    if (distance === input.maxDistance) return;
    const next = index.neighboursOf(shape.focus.rootThreadId, reached);
    const fitting = Math.max(1, Math.floor(family.width / MIN_FAMILY_WIDTH));
    const drawn = next.slice(0, fitting);
    hiddenFamilies += next.length - drawn.length;
    for (const { root } of next) reached.add(root);
    if (drawn.length === 0) return;
    const share = family.width / drawn.length;
    const single = drawn.length === 1;
    const spacing = single
      ? share
      : Math.max(
          Math.min(share, MAX_FAMILY_WIDTH),
          drawn.some(({ root }) => families.get(root)!.length > 1) ? share : 0,
        );
    const linkTop = foot + 4;
    const linkBottom = linkTop + (single ? LINK_HEIGHT : SPLIT_LINK_HEIGHT);
    const middle = (linkTop + linkBottom) / 2;
    for (const [place, { root, talkedWith, candidates }] of drawn.entries()) {
      const nextX = x + (place - (drawn.length - 1) / 2) * spacing;
      const bend = Math.min(12, Math.abs(nextX - x) / 2);
      links.push({
        rootThreadId: root,
        distance: distance + 1,
        path:
          bend < 1
            ? linePath(nextX, linkTop, linkBottom)
            : `M${round(x)},${round(linkTop)}L${round(x)},${round(middle - bend)}${linePath(nextX, middle, linkBottom, x, bend)}`,
      });
      drawFamily({
        candidates,
        talkedWith,
        distance: distance + 1,
        x: nextX,
        top: linkBottom + 8,
        width: single ? family.width : spacing,
        labelWidth: single ? null : spacing - 14,
      });
    }
  };
  drawFamily({
    candidates: [focus],
    talkedWith: new Map(),
    distance: 0,
    x: input.width / 2,
    top: 0,
    width: input.width - EDGE * 2,
    labelWidth: null,
  });
  return {
    width: input.width,
    height,
    focus: lines.find((line) => line.thread.id === focus.id)!,
    marks: lines,
    links,
    subagents,
    hiddenFamilies,
  };
}

/**
 * Lays a thread family out top to bottom around the open thread: where it came from above it, the
 * family's other forks evenly to its sides, and the families it exchanged messages with below.
 * Shortens its lines, then leaves out the furthest families, to stay within `maxHeight`.
 */
export function layoutThreadFamily(input: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly width: number;
  readonly maxDistance: number;
  readonly maxHeight: number;
}): ThreadFamilyMap | null {
  for (let maxDistance = input.maxDistance; maxDistance >= 0; maxDistance -= 1) {
    for (const stretch of [1, 0.8, 0.6, 0.45]) {
      const map = layoutAt({ ...input, maxDistance, stretch });
      if (map === null || map.height <= input.maxHeight) return map;
    }
  }
  return null;
}

/** The threads and families between a drawn thread and the open one, and who the thread talked to. */
export function threadFamilyRoute(
  marks: ReadonlyArray<ThreadFamilyMark>,
  family: OrchestrationV2ThreadFamilyActivity,
  threadId: ThreadId,
): ReadonlySet<ThreadId> {
  const byId = new Map(family.threads.map((thread) => [thread.id, thread]));
  const drawn = new Set(marks.map((mark) => mark.thread.id));
  const upFrom = (id: ThreadId) => {
    const chain: ThreadId[] = [];
    let next: ThreadId | null = id;
    while (next !== null && byId.has(next) && !chain.includes(next)) {
      chain.push(next);
      next = byId.get(next)!.parentThreadId;
    }
    return chain;
  };
  const route = new Set<ThreadId>();
  const focusOf = (rootThreadId: ThreadId) =>
    marks.find((mark) => mark.role === "focus" && mark.thread.rootThreadId === rootThreadId);
  let from: ThreadId | undefined = threadId;
  while (from !== undefined) {
    const { rootThreadId, distance }: Member = byId.get(from)!;
    const focus = focusOf(rootThreadId);
    if (focus === undefined) break;
    const up = upFrom(from);
    const down = upFrom(focus.thread.id);
    const meeting = up.find((id) => down.includes(id));
    for (const chain of [up, down]) {
      for (const id of chain) {
        route.add(id);
        if (id === meeting) break;
      }
    }
    // Families hang from the one that led to them, whose middle line is the nearest above.
    const above = marks
      .filter(
        (mark) =>
          mark.role === "focus" &&
          mark.thread.distance === distance - 1 &&
          family.messages.some(({ fromThreadId, toThreadId }) => {
            const roots = [
              byId.get(fromThreadId)?.rootThreadId,
              byId.get(toThreadId)?.rootThreadId,
            ];
            return roots.includes(rootThreadId) && roots.includes(mark.thread.rootThreadId);
          }),
      )
      .at(0);
    from = above?.thread.id;
  }
  for (const { fromThreadId, toThreadId } of family.messages) {
    if (fromThreadId !== threadId && toThreadId !== threadId) continue;
    const other = fromThreadId === threadId ? toThreadId : fromThreadId;
    const shown = upFrom(other).find((id) => drawn.has(id));
    if (shown !== undefined) route.add(shown);
  }
  return route;
}

/** A thread's own colour, or that of the closest thread above it that has one. */
export function threadFamilyColor<Color>(
  family: OrchestrationV2ThreadFamilyActivity,
  colors: Readonly<Record<string, Color>>,
  threadId: ThreadId,
): Color | undefined {
  const seen = new Set<ThreadId>();
  let next: ThreadId | null = threadId;
  while (next !== null && !seen.has(next)) {
    const id: ThreadId = next;
    const color = colors[id];
    if (color !== undefined) return color;
    seen.add(id);
    next = family.threads.find((thread) => thread.id === id)?.parentThreadId ?? null;
  }
  return undefined;
}

/**
 * Changes when a family member the shell carries appears, leaves, is renamed, or starts or ends a
 * turn, so a loaded family's activity knows to refresh. Streaming output leaves it alone.
 */
export function threadFamilyActivitySignal(
  threads: ReadonlyArray<
    Pick<OrchestrationV2ThreadShell, "id" | "title" | "lineage" | "latestRunId" | "activeRunId">
  >,
  threadId: ThreadId,
): string {
  const rootId = threads.find((thread) => thread.id === threadId)?.lineage.rootThreadId ?? threadId;
  return threads
    .filter((thread) => thread.lineage.rootThreadId === rootId)
    .map(
      (thread) =>
        `${thread.id}\u001f${thread.latestRunId ?? ""}\u001f${thread.activeRunId === null}\u001f${thread.title}`,
    )
    .join("\u001e");
}
