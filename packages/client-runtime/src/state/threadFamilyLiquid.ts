import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamilyActivity,
  OrchestrationV2ThreadFamilyMember as Member,
} from "@t3tools/contracts/orchestrationV2";

import {
  indexFamilies,
  shapeFamily,
  type FamilyShape,
  type ThreadFamilyDrawing,
  type ThreadFamilyMark,
} from "./threadFamilyShape.ts";

/** Places along a body where its width is known. */
export const LIQUID_STATIONS = 97;

const TOP = 16;
const FOCUS_HEIGHT = 252;
const ANCESTOR_HEIGHT = 112;
const FAMILY_HEIGHT = 88;
const FORK_STEP = 62;
const MIN_FORK_STEP = 42;
/** Above a thread's first fork, where its own name goes on up to two lines. */
const FORKS_TOP = 46;
const FORK_OFFSET = 42;
const FAMILY_GAP = 38;
const SUBAGENTS_HEIGHT = 20;
const LABEL_GAP = 28;
const FORK_LABEL_GAP = FORK_OFFSET + 17;
const MAX_LABEL_WIDTH = 240;
/** Each family further away is drawn a little smaller, fainter and softer. */
const RECESSION = 0.9;
const STRENGTHS = [1, 0.82, 0.68, 0.56] as const;
const MIN_STRENGTH = 0.34;
const MAX_SOFTNESS = 2;

const STRETCHES = [1, 0.86, 0.74] as const;
const FORK_LIMITS = [Number.POSITIVE_INFINITY, 6, 3] as const;
/** Families kept in view while folding more forks away would still make room. */
const KEPT_FAMILIES = 2;

/** A thread as one stretched body, wide where its turns were dense and thin where it paused. */
export interface ThreadFamilyBody extends ThreadFamilyMark {
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
  /** Half widths to each side at `LIQUID_STATIONS` places from top to bottom; negative is open. */
  readonly left: ReadonlyArray<number>;
  readonly right: ReadonlyArray<number>;
  /** 0 to about 1: how busy the thread was at each place. */
  readonly heat: ReadonlyArray<number>;
  readonly strength: number;
  readonly softness: number;
  /** Messages exchanged with the nearer family, on the middle thread of one further away. */
  readonly messages: number;
  readonly label: {
    readonly side: "left" | "right";
    /** From the body's middle to the name. */
    readonly gap: number;
    readonly width: number;
    readonly y: number;
    /** `y` is the middle of the name instead of its top. */
    readonly centered: boolean;
  };
}

/** Where a fork flows out of its parent. */
export interface ThreadFamilyNeck {
  readonly threadId: ThreadId;
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
  readonly halfWidth: number;
  readonly strength: number;
  readonly softness: number;
}

export interface ThreadFamilyLiquid extends ThreadFamilyDrawing<ThreadFamilyBody> {
  readonly necks: ReadonlyArray<ThreadFamilyNeck>;
}

interface Vessel extends Omit<ThreadFamilyBody, "left" | "right" | "heat"> {
  readonly halfWidth: number;
  /** Runs on into the thread above or below instead of closing. */
  readonly joinsAbove: boolean;
  readonly joinsBelow: boolean;
}

const sumOf = (values: ReadonlyArray<number>) => values.reduce((sum, value) => sum + value, 0);

/** Stretches `values` so the quietest place inside the body becomes thin and the busiest 1. */
function contrast(values: ReadonlyArray<number>): number[] {
  const most = Math.max(...values) || 1;
  const inside = values.slice(Math.floor(values.length * 0.12), Math.floor(values.length * 0.88));
  const least = Math.min(...inside) * 0.7;
  return values.map((value) => Math.max(0, (value - least) / (most - least || 1)));
}

/** The outline of a body from when its thread's turns ran, with long pauses shortened. */
function outline(vessel: Vessel): Pick<ThreadFamilyBody, "left" | "right" | "heat"> {
  const { thread } = vessel;
  const height = vessel.bottom - vessel.top;
  const bursts = thread.bursts.length > 0 ? thread.bursts : [[thread.startedAt, 1] as const];
  let clock = 0;
  const times = bursts.map(([startedAt], index) => {
    if (index > 0) {
      const pause = Math.max(0, startedAt - bursts[index - 1]![0]);
      clock += 0.35 + 0.7 * Math.log2(1 + pause / 2400) ** 1.35;
    }
    return clock;
  });
  const margin = Math.min(0.2, 12 / height);
  const places = times.map(
    (time) => height * (clock > 0 ? margin + (1 - 2 * margin) * (time / clock) : 0.45),
  );
  const broad = Math.max(9, height * 0.05, (height * 0.26) / Math.sqrt(bursts.length));
  const fine = Math.max(4.2, broad * 0.4);
  const stations = Array.from(
    { length: LIQUID_STATIONS },
    (_, station) => (height * station) / (LIQUID_STATIONS - 1),
  );
  const density = (spread: number, counts: (index: number) => boolean) =>
    contrast(
      stations.map((y) =>
        sumOf(
          bursts.map(([, turns], index) =>
            counts(index) ? turns * Math.exp(-(((y - places[index]!) / spread) ** 2) / 2) : 0,
          ),
        ),
      ),
    );
  const overall = density(broad, () => true);
  // Alternate bursts shape each side, so the two are alike without being mirrored.
  const sides =
    bursts.length < 5
      ? [overall, overall]
      : [density(fine, (index) => index % 2 === 0), density(fine, (index) => index % 2 === 1)];
  const widest = vessel.halfWidth * (0.5 + 0.5 * Math.min(1, Math.sqrt(thread.turnCount / 36)));
  const closing = (distance: number, joins: boolean) => {
    const reach = joins ? height * 0.1 : Math.min(22, height * 0.34);
    // The last station can land a hair past the end.
    const near = Math.min(1, Math.max(0, distance / reach));
    return { open: Math.sqrt(1 - (1 - near) ** 2), beyond: joins ? -0.7 : -8 };
  };
  const ends = stations.map((y) => {
    const above = closing(y, vessel.joinsAbove);
    const below = closing(height - y, vessel.joinsBelow);
    return above.open < below.open ? above : below;
  });
  const edge = (side: ReadonlyArray<number>) =>
    overall.map((value, station) => {
      const { open, beyond } = ends[station]!;
      const busy = 0.56 * value ** 0.85 + 0.44 * side[station]! ** 0.85;
      return (-0.7 + (widest + 0.7) * busy) * open + beyond * (1 - open);
    });
  const [left, right] = sides as [number[], number[]];
  return {
    left: edge(left),
    right: edge(right),
    heat: overall.map(
      (value, station) =>
        (0.3 + 0.85 * (0.55 * value + 0.45 * Math.max(left[station]!, right[station]!))) *
        ends[station]!.open,
    ),
  };
}

interface DrawnFamily {
  readonly focus: Member;
  readonly distance: number;
  readonly messages: number;
  readonly talkedWith: ReadonlyMap<ThreadId, number>;
}

function stack(input: {
  readonly families: ReadonlyArray<DrawnFamily & { readonly shape: FamilyShape }>;
  readonly byId: ReadonlyMap<ThreadId, Member>;
  readonly width: number;
  readonly hasSubagents: boolean;
  readonly stretch: number;
}) {
  const x = input.width / 2;
  const vessels: Vessel[] = [];
  const necks: ThreadFamilyNeck[] = [];
  let y = TOP;
  for (const { distance, messages, talkedWith, shape } of input.families) {
    const scale = RECESSION ** distance;
    const tall = scale * input.stretch;
    const strength = STRENGTHS[Math.min(distance, STRENGTHS.length - 1)]!;
    const softness = 1 + distance * 0.28;
    const labelWidth = (gap: number) => Math.min(MAX_LABEL_WIDTH, x - gap - 2);
    const branches = [...shape.branches].sort(
      ([, a], [, b]) => Math.abs(a.lane) - Math.abs(b.lane),
    );
    const last = shape.spine.length - 1;
    for (const [place, thread] of shape.spine.entries()) {
      const isFocus = place === last;
      const hops = last - place;
      const sides = ([-1, 1] as const).map((side) => ({
        side,
        forks: branches.filter(
          ([, branch]) => branch.spineIndex === place && Math.sign(branch.lane) === side,
        ),
      }));
      const rows = Math.max(...sides.map(({ forks }) => forks.length));
      const step = Math.max(MIN_FORK_STEP, FORK_STEP * tall);
      const head = rows > 0 ? FORKS_TOP : 0;
      const own = isFocus ? (distance === 0 ? FOCUS_HEIGHT : FAMILY_HEIGHT) : ANCESTOR_HEIGHT;
      const height = Math.max(own * tall, head + rows * step + (isFocus ? 34 : 8) * tall);
      const top = y;
      const bottom = y + height;
      const alone = isFocus && distance > 0 && rows === 0;
      vessels.push({
        thread,
        role: isFocus ? "focus" : "ancestor",
        tone:
          distance === 0
            ? isFocus
              ? 0
              : 1
            : Math.min(5, distance + (talkedWith.has(thread.id) ? 1 : 2)),
        hiddenForks: shape.hiddenForks.get(thread.id) ?? 0,
        x,
        top,
        bottom,
        halfWidth: (isFocus ? 18 : 12.5) * scale,
        joinsAbove: place > 0,
        joinsBelow: !isFocus,
        strength: Math.max(MIN_STRENGTH, strength * (1 - 0.1 * hops)),
        softness: Math.min(MAX_SOFTNESS, softness + 0.12 * hops),
        messages: isFocus ? messages : 0,
        label: {
          side: "right",
          gap: LABEL_GAP,
          width: labelWidth(LABEL_GAP),
          y: alone ? (top + bottom) / 2 : top + 3,
          centered: alone,
        },
      });
      for (const { side, forks } of sides) {
        for (const [row, [id, branch]] of forks.entries()) {
          const forkX = x + side * FORK_OFFSET * scale;
          const middle = top + head + (row + 0.5) * step;
          const nested = branch.depth > 0;
          const joinsBelow = forks.slice(row + 1).some(([, { parentId }]) => parentId === id);
          const look = {
            strength: Math.max(MIN_STRENGTH, strength * (1 - 0.12 * (branch.depth + 1))),
            softness: Math.min(MAX_SOFTNESS, softness + 0.12 * (branch.depth + 1)),
          };
          const gap = FORK_LABEL_GAP * scale - FORK_OFFSET * scale;
          vessels.push({
            thread: input.byId.get(id)!,
            role: "fork",
            tone: Math.min(
              5,
              distance === 0
                ? 1 + Math.min(2, branch.depth)
                : distance + 2 + Math.min(1, branch.depth) - (talkedWith.has(id) ? 1 : 0),
            ),
            hiddenForks: shape.hiddenForks.get(id) ?? 0,
            x: forkX,
            top: middle - step * 0.47,
            bottom: middle + step * (joinsBelow ? 0.53 : 0.41),
            halfWidth: 11 * scale,
            joinsAbove: nested,
            joinsBelow,
            ...look,
            messages: 0,
            label: {
              side: side < 0 ? "left" : "right",
              gap,
              width: labelWidth(FORK_LABEL_GAP * scale),
              y: middle,
              centered: true,
            },
          });
          if (nested) continue;
          necks.push({
            threadId: id,
            from: { x, y: middle - step * 0.61 },
            to: { x: forkX, y: middle - step * 0.23 },
            halfWidth: 4.5 * scale,
            ...look,
          });
        }
      }
      y = bottom + (isFocus ? 0 : 4 * tall);
    }
    if (distance === 0 && input.hasSubagents) y += SUBAGENTS_HEIGHT;
    y += FAMILY_GAP * tall;
  }
  return { vessels, necks, height: y - FAMILY_GAP * input.stretch * 0.5 };
}

/**
 * Lays a thread family out as one column of liquid: the open thread in the middle with the threads
 * it came from above, its forks beside them, and the families it exchanged messages with below.
 * Shortens the bodies, folds forks away and leaves out the furthest families to stay within
 * `maxHeight`; null when even the open thread's own family does not fit.
 */
export function layoutLiquidThreadFamily(input: {
  readonly family: OrchestrationV2ThreadFamilyActivity;
  readonly currentThreadId: ThreadId;
  readonly width: number;
  readonly maxDistance: number;
  readonly maxHeight: number;
}): ThreadFamilyLiquid | null {
  const index = indexFamilies(input.family, input.currentThreadId);
  if (index === null) return null;
  const { byId, focus, subagents } = index;
  const reached = new Set<ThreadId>([focus.rootThreadId]);
  const families: DrawnFamily[] = [{ focus, distance: 0, messages: 0, talkedWith: new Map() }];
  // Grows while it is walked, so families come out nearest first.
  for (const near of families) {
    if (near.distance === input.maxDistance) break;
    for (const next of index.neighboursOf(near.focus.rootThreadId, reached)) {
      reached.add(next.root);
      families.push({
        focus: next.candidates[0]!,
        distance: near.distance + 1,
        messages: next.messages,
        talkedWith: next.talkedWith,
      });
    }
  }

  for (const maxForksEachSide of FORK_LIMITS) {
    const shaped = families.map((family) => ({
      ...family,
      shape: shapeFamily(
        index.families.get(family.focus.rootThreadId) ?? [family.focus],
        family.focus,
        { maxForksEachSide, even: false },
      ),
    }));
    const fewest = maxForksEachSide === FORK_LIMITS.at(-1) ? 1 : 1 + KEPT_FAMILIES;
    for (let count = shaped.length; count >= Math.min(fewest, shaped.length); count -= 1) {
      for (const stretch of STRETCHES) {
        const { vessels, necks, height } = stack({
          families: shaped.slice(0, count),
          byId,
          width: input.width,
          hasSubagents: subagents.length > 0,
          stretch,
        });
        if (height > input.maxHeight) continue;
        const marks = vessels.map((vessel): ThreadFamilyBody => ({
          ...vessel,
          ...outline(vessel),
        }));
        return {
          width: input.width,
          height,
          focus: marks.find((mark) => mark.thread.id === focus.id)!,
          marks,
          necks,
          subagents,
          hiddenFamilies: shaped.length - count,
        };
      }
    }
  }
  return null;
}
