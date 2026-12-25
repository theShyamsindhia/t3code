import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamilyActivityThread,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";

type FamilyThread = OrchestrationV2ThreadFamilyActivityThread;

/** A longer pause than this takes no more room, so a quiet month doesn't flatten the busy days. */
const MAX_PAUSE_SECONDS = 14 * 60 * 60;
const ROW_HEIGHT = 46;
/** From a row's top to its stream; the name sits in between. */
const STREAM_OFFSET = 30;
const SUBAGENT_ROOM = 18;
const AXIS_HEIGHT = 26;
const MIN_STREAM_LENGTH = 15;
const STEM_REACH = 16;
const LABEL_GAP = 12;
const SUBAGENT_MERGE_DISTANCE = 14;
const ACTIVITY_SPREAD = 7;
const MIN_TICK_DISTANCE = 66;
const NOW_CLEARANCE = 56;

export interface ThreadFamilyStream {
  readonly thread: FamilyThread;
  readonly parent: FamilyThread | null;
  readonly turnCount: number;
  readonly lastActiveAt: number;
  readonly startX: number;
  readonly endX: number;
  readonly y: number;
  readonly label: { readonly x: number; readonly width: number };
  /** Closed SVG outline, thicker where the thread had more turns. */
  readonly outline: string;
  readonly stem: { readonly path: string; readonly x: number; readonly y: number } | null;
}

export interface ThreadFamilySubagents {
  readonly owner: FamilyThread;
  readonly threads: ReadonlyArray<FamilyThread>;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly outline: string;
  readonly stem: string;
}

export interface ThreadFamilyMap {
  readonly height: number;
  readonly axisY: number;
  readonly nowX: number;
  readonly ticks: ReadonlyArray<{ readonly x: number; readonly label: string }>;
  readonly streams: ReadonlyArray<ThreadFamilyStream>;
  readonly subagents: ReadonlyArray<ThreadFamilySubagents>;
}

const round = (value: number) => Math.round(value * 10) / 10;
const point = (x: number, y: number) => `${round(x)},${round(y)}`;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function timeScale(times: ReadonlyArray<number>, left: number, right: number) {
  const stops = [...new Set(times)].sort((a, b) => a - b);
  const offsets = [0];
  for (let index = 1; index < stops.length; index += 1) {
    offsets.push(
      offsets[index - 1]! + Math.min(MAX_PAUSE_SECONDS, stops[index]! - stops[index - 1]!),
    );
  }
  const total = offsets.at(-1) || 1;
  return (time: number) => {
    let low = 0;
    let high = stops.length - 1;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (stops[middle]! < time) low = middle + 1;
      else high = middle;
    }
    const before = Math.max(0, low - 1);
    const span = stops[low]! - stops[before]!;
    const progress = span === 0 ? 1 : clamp((time - stops[before]!) / span, 0, 1);
    const offset = offsets[before]! + progress * (offsets[low]! - offsets[before]!);
    return left + (offset / total) * (right - left);
  };
}

/**
 * Lays a thread family out as streams through time, left to right. Every fork leaves its parent
 * where it split off and takes the nearest row its stream, name and stem fit in. Subagents hang
 * from the thread that started them. A thread whose parent is gone or hidden starts its own row.
 */
export function layoutThreadFamily(input: {
  readonly threads: ReadonlyArray<FamilyThread>;
  readonly nowSeconds: number;
  readonly width: number;
  readonly measureLabel: (title: string) => number;
  readonly formatDay: (epochSeconds: number) => string;
}): ThreadFamilyMap {
  const byId = new Map(input.threads.map((thread) => [thread.id, thread]));
  // A subagent's own subagents hang from the thread that is drawn as a stream.
  const streamOwner = (thread: FamilyThread): FamilyThread | null => {
    const seen = new Set<ThreadId>([thread.id]);
    let parentId = thread.parentThreadId;
    while (parentId !== null && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (parent === undefined) return null;
      if (parent.relationshipToParent !== "subagent") return parent;
      parentId = parent.parentThreadId;
    }
    return null;
  };
  const streamThreads: FamilyThread[] = [];
  const subagentsByOwner = new Map<ThreadId, FamilyThread[]>();
  for (const thread of input.threads) {
    const owner = streamOwner(thread);
    if (thread.relationshipToParent === "subagent" && owner !== null) {
      const siblings = subagentsByOwner.get(owner.id);
      if (siblings) siblings.push(thread);
      else subagentsByOwner.set(owner.id, [thread]);
    } else streamThreads.push(thread);
  }

  const right = input.width - 6;
  const times = input.threads.flatMap((thread) => [
    thread.startedAt,
    ...thread.turns.map(([at]) => at),
  ]);
  const now = Math.max(input.nowSeconds, ...times);
  const x = timeScale([...times, now], 4, right);

  interface Placed {
    readonly thread: FamilyThread;
    readonly parent: Placed | null;
    readonly row: number;
    readonly startX: number;
    readonly endX: number;
    readonly stemX: number;
    readonly label: { readonly x: number; readonly width: number };
    readonly lastActiveAt: number;
  }
  const placed = new Map<ThreadId, Placed>();
  const taken = new Map<number, Array<readonly [number, number]>>();
  const isFree = (row: number, from: number, to: number) =>
    !(taken.get(row) ?? []).some(([start, end]) => from < end && to > start);
  const take = (row: number, from: number, to: number) => {
    const spans = taken.get(row);
    if (spans) spans.push([from, to]);
    else taken.set(row, [[from, to]]);
  };

  const place = (thread: FamilyThread) => {
    if (placed.has(thread.id)) return;
    const owner = streamOwner(thread);
    const parent = owner === null ? null : (placed.get(owner.id) ?? null);
    const lastTurn = thread.turns.at(-1);
    const lastActiveAt = Math.max(thread.startedAt, lastTurn?.[0] ?? 0);
    const latestStart = Math.max(4, right - MIN_STREAM_LENGTH);
    const stemX =
      parent === null
        ? 0
        : clamp(x(thread.forkedAt ?? thread.startedAt), parent.startX + 5, parent.endX - 5);
    const startX = Math.min(
      latestStart,
      parent === null ? x(thread.startedAt) : Math.max(x(thread.startedAt), stemX + STEM_REACH),
    );
    const endX = clamp(x(lastActiveAt), startX + MIN_STREAM_LENGTH, right);
    const labelWidth = Math.min(input.measureLabel(thread.title), input.width);
    const label = { x: clamp(startX, 0, Math.max(0, input.width - labelWidth)), width: labelWidth };
    const from = Math.min(label.x, startX) - LABEL_GAP / 2;
    const to = Math.max(label.x + labelWidth, endX) + LABEL_GAP / 2;

    const parentRow = parent?.row ?? 0;
    let best: { readonly row: number; readonly cost: number } | null = null;
    for (let distance = parent === null ? 0 : 1; ; distance += 1) {
      if (best !== null && distance >= best.cost) break;
      for (const side of distance === 0 ? [1] : [1, -1]) {
        const row = parentRow + side * distance;
        if (!isFree(row, from, to)) continue;
        let cost = distance;
        if (parent !== null) {
          for (let between = parentRow + side; between !== row; between += side) {
            if (!isFree(between, stemX - 2, startX)) cost += 4;
          }
          // A stem going up leaves through its parent's name.
          const crossesName =
            stemX > parent.label.x - 6 && stemX < parent.label.x + parent.label.width + 6;
          if (side < 0) cost += crossesName ? 3 : 0.3;
          for (const other of placed.values()) {
            if (Math.sign(other.row - parentRow) === side) cost += 0.35;
          }
        }
        if (best === null || cost < best.cost) best = { row, cost };
      }
    }
    const row = best.row;
    take(row, from, to);
    if (parent !== null) {
      const side = Math.sign(row - parentRow);
      for (let between = parentRow + side; between !== row; between += side) {
        take(between, stemX - 4, startX);
      }
    }
    placed.set(thread.id, { thread, parent, row, startX, endX, stemX, label, lastActiveAt });
  };
  // Parents first. A clock that moved back can leave a fork older than its parent.
  const placeWithAncestors = (thread: FamilyThread, visiting: ReadonlySet<ThreadId>) => {
    const owner = streamOwner(thread);
    if (owner !== null && !placed.has(owner.id) && !visiting.has(owner.id)) {
      placeWithAncestors(owner, new Set([...visiting, owner.id]));
    }
    place(thread);
  };
  for (const thread of streamThreads) placeWithAncestors(thread, new Set([thread.id]));

  const rowsWithSubagents = new Set(
    [...placed.values()]
      .filter(({ thread }) => subagentsByOwner.has(thread.id))
      .map(({ row }) => row),
  );
  const rows = [...new Set([...placed.values()].map(({ row }) => row))].sort((a, b) => a - b);
  const rowY = new Map<number, number>();
  let top = 0;
  for (const row of rows) {
    rowY.set(row, top + STREAM_OFFSET);
    top += ROW_HEIGHT + (rowsWithSubagents.has(row) ? SUBAGENT_ROOM : 0);
  }

  const activity = new Map(
    [...placed.values()].map(({ thread }) => {
      const turns = thread.turns.map(([at, count]) => [x(at), count] as const);
      return [
        thread.id,
        (at: number) =>
          turns.reduce(
            (sum, [turnX, count]) =>
              Math.abs(at - turnX) > ACTIVITY_SPREAD * 4
                ? sum
                : sum + count * Math.exp(-((at - turnX) ** 2) / (2 * ACTIVITY_SPREAD ** 2)),
            0,
          ),
      ] as const;
    }),
  );
  let busiest = 0;
  for (const { thread, startX, endX } of placed.values()) {
    for (let at = startX; at <= endX; at += 4) {
      busiest = Math.max(busiest, activity.get(thread.id)!(at));
    }
  }
  const halfThickness = ({ thread, startX, endX }: Placed, at: number) => {
    const thinnest = endX - startX < MIN_STREAM_LENGTH + 7 ? 4 : 1.25;
    const share = busiest === 0 ? 0 : Math.min(1, activity.get(thread.id)!(at) / busiest);
    return (thinnest + 9 * Math.sqrt(share)) * Math.min(1, 0.35 + (at - startX) / 10);
  };

  const streams = [...placed.values()].map((stream): ThreadFamilyStream => {
    const { thread, parent, startX, endX, stemX, label, lastActiveAt } = stream;
    const y = rowY.get(stream.row)!;
    const samples = Math.max(4, Math.ceil((endX - startX) / 2.5));
    const upper: string[] = [];
    const lower: string[] = [];
    for (let sample = 0; sample <= samples; sample += 1) {
      const at = startX + ((endX - startX) * sample) / samples;
      const half = halfThickness(stream, at);
      upper.push(point(at, y - half));
      lower.unshift(point(at, y + half));
    }
    const cap = round(halfThickness(stream, endX));
    const parentY = parent === null ? 0 : rowY.get(parent.row)!;
    const bend = Math.max((startX - stemX) / 2, 9);
    return {
      thread,
      parent: parent?.thread ?? null,
      turnCount: thread.turns.reduce((sum, [, count]) => sum + count, 0),
      lastActiveAt,
      startX,
      endX,
      y,
      label,
      outline: `M${upper.join("L")}A${cap},${cap} 0 0 1 ${lower.join("L")}Z`,
      stem:
        parent === null
          ? null
          : {
              x: stemX,
              y: parentY,
              path: `M${point(stemX, parentY)}C${point(stemX + bend, parentY)} ${point(startX - bend, y)} ${point(startX, y)}`,
            },
    };
  });

  const subagents = [...placed.values()].flatMap((stream): ReadonlyArray<ThreadFamilySubagents> => {
    const groups: Array<{ readonly x: number; readonly threads: FamilyThread[] }> = [];
    for (const thread of subagentsByOwner.get(stream.thread.id) ?? []) {
      const at = clamp(x(thread.startedAt), stream.startX + 2, stream.endX - 2);
      const last = groups.at(-1);
      if (last !== undefined && at - last.x < SUBAGENT_MERGE_DISTANCE) last.threads.push(thread);
      else groups.push({ x: at, threads: [thread] });
    }
    const streamY = rowY.get(stream.row)!;
    return groups.map((group) => {
      const radius = Math.min(6.5, 2.3 + 1.35 * Math.sqrt(group.threads.length));
      const edge = streamY + halfThickness(stream, group.x);
      const y = edge + 9 + radius;
      const tip = y - radius * 1.9;
      const { x: at } = group;
      return {
        owner: stream.thread,
        threads: group.threads,
        x: at,
        y,
        radius,
        stem: `M${point(at, streamY)}L${point(at, tip)}`,
        outline: `M${point(at, tip)}C${point(at + radius * 0.5, y - radius)} ${point(at + radius, y - radius * 0.5)} ${point(at + radius, y)}A${round(radius)},${round(radius)} 0 1 1 ${point(at - radius, y)}C${point(at - radius, y - radius * 0.5)} ${point(at - radius * 0.5, y - radius)} ${point(at, tip)}Z`,
      };
    });
  });

  const nowX = x(now);
  const ticks: Array<{ readonly x: number; readonly label: string }> = [];
  let lastDay: string | null = null;
  for (const time of [...times].sort((a, b) => a - b)) {
    const label = input.formatDay(time);
    if (label === lastDay) continue;
    lastDay = label;
    const at = x(time);
    const previous = ticks.at(-1);
    if (nowX - at < NOW_CLEARANCE) break;
    if (previous === undefined || at - previous.x >= MIN_TICK_DISTANCE)
      ticks.push({ x: at, label });
  }

  return { height: top + AXIS_HEIGHT, axisY: top + 4, nowX, ticks, streams, subagents };
}

/**
 * Changes when a family member the shell carries appears, leaves, is renamed or starts a turn, so
 * a loaded family's activity knows to refresh. Streaming output leaves it alone.
 */
export function threadFamilyActivitySignal(
  threads: ReadonlyArray<
    Pick<OrchestrationV2ThreadShell, "id" | "title" | "lineage" | "latestRunId">
  >,
  threadId: ThreadId,
): string {
  const rootId = threads.find((thread) => thread.id === threadId)?.lineage.rootThreadId ?? threadId;
  return threads
    .filter((thread) => thread.lineage.rootThreadId === rootId)
    .map((thread) => `${thread.id}\u001f${thread.latestRunId ?? ""}\u001f${thread.title}`)
    .join("\u001e");
}
