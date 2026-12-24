import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isThreadRunWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";

/** How far a chat sits from the middle of the strip, which sets how much room its pill gets. */
export type DockStep = "near" | "mid" | "far";

/** Per side, counted out from the middle. */
const NEAR_PER_SIDE = 2;
const MID_PER_SIDE = 3;
/** How many more of the warmest chats one side may hold before the next goes to the other. */
const MAX_LEAN = 2;
/** The hottest tint, for a chat that is live or was active within the hour. */
const HEAT_LEVELS = 5;
/** A chat idle this long has cooled completely. */
const COLD_AFTER_HOURS = 14 * 24;

export interface DockChat {
  readonly key: string;
  /** Working or waiting on the user. */
  readonly live: boolean;
  readonly activeAt: string;
}

/** The warmest chat in the middle; each side lists its chats from the middle outward. */
export interface DockArrangement {
  readonly center: string | null;
  readonly left: readonly string[];
  readonly right: readonly string[];
}

export const EMPTY_DOCK_ARRANGEMENT: DockArrangement = { center: null, left: [], right: [] };

export function dockThreadChat(key: string, thread: EnvironmentThreadShell): DockChat {
  return {
    key,
    live: resolveThreadRequest(thread) !== null || isThreadRunWorking(thread),
    activeAt: resolveThreadActivityTimestamp(thread) ?? thread.createdAt,
  };
}

/** Live chats first, then the most recently active. */
export function dockKeysByWarmth(chats: readonly DockChat[]): string[] {
  return chats
    .map((chat) => ({ ...chat, at: Date.parse(chat.activeAt) || 0 }))
    .sort(
      (left, right) =>
        Number(right.live) - Number(left.live) ||
        right.at - left.at ||
        (left.key < right.key ? -1 : 1),
    )
    .map((chat) => chat.key);
}

/** 0 (cold) to 5. Cools fast at first, so an hour, a day and a week ago all look different. */
export function dockHeat(chat: DockChat, now: string): number {
  if (chat.live) return HEAT_LEVELS;
  const hours = Math.max(0, Date.parse(now) - (Date.parse(chat.activeAt) || 0)) / 3_600_000;
  const heat = 1 - Math.log2(1 + hours) / Math.log2(1 + COLD_AFTER_HOURS);
  return Math.max(0, Math.round(heat * HEAT_LEVELS));
}

/** By place rather than rank, so a pill keeps its width for as long as it keeps its place. */
export function dockSteps({ center, left, right }: DockArrangement): Map<string, DockStep> {
  const steps = new Map<string, DockStep>();
  if (center !== null) steps.set(center, "near");
  for (const side of [left, right]) {
    for (const [index, key] of side.entries()) {
      steps.set(
        key,
        index < NEAR_PER_SIDE ? "near" : index < NEAR_PER_SIDE + MID_PER_SIDE ? "mid" : "far",
      );
    }
  }
  return steps;
}

/**
 * Chats keep their side while they cool, so one that warms up only shifts the pills between it and
 * the middle. Ranking alone would alternate sides and swap every pill on each new message.
 */
export function arrangeDock(
  previous: DockArrangement,
  keysByWarmth: readonly string[],
): DockArrangement {
  const [center, ...rest] = keysByWarmth;
  if (center === undefined) return EMPTY_DOCK_ARRANGEMENT;
  const sides = new Map<string, "left" | "right">();
  for (const key of previous.left) sides.set(key, "left");
  for (const key of previous.right) sides.set(key, "right");
  // The chat it replaces takes the place it left.
  const vacated = sides.get(center);
  if (previous.center !== null && vacated !== undefined) sides.set(previous.center, vacated);
  const left: string[] = [];
  const right: string[] = [];
  for (const key of rest) {
    const lean = right.length - left.length;
    const side =
      lean >= MAX_LEAN
        ? "left"
        : lean <= -MAX_LEAN
          ? "right"
          : (sides.get(key) ?? (lean > 0 ? "left" : "right"));
    (side === "left" ? left : right).push(key);
  }
  return { center, left, right };
}

/**
 * Keeps every pill where it is, for while the pointer is over the strip. A chat that leaves only
 * closes its own gap, and new ones wait at the outer end.
 */
export function holdDock(
  previous: DockArrangement,
  keysByWarmth: readonly string[],
): DockArrangement {
  const listed = new Set(keysByWarmth);
  const left = previous.left.filter((key) => listed.has(key));
  const right = previous.right.filter((key) => listed.has(key));
  const center =
    previous.center !== null && listed.has(previous.center)
      ? previous.center
      : ((right.length >= left.length ? right : left).shift() ?? null);
  if (center === null) return arrangeDock(previous, keysByWarmth);
  const placed = new Set([center, ...left, ...right]);
  for (const key of keysByWarmth) {
    if (!placed.has(key)) (right.length > left.length ? left : right).push(key);
  }
  return { center, left, right };
}

/** Left to right, as the strip shows them. */
export function dockKeysInOrder({ center, left, right }: DockArrangement): string[] {
  return center === null ? [] : [...left.toReversed(), center, ...right];
}
