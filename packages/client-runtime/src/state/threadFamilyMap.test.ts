import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadFamilyMember } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import { layoutLiquidThreadFamily, type ThreadFamilyLiquid } from "./threadFamilyLiquid.ts";
import {
  layoutThreadFamily,
  threadFamilyColor,
  threadFamilyRoute,
  type ThreadFamilyMap,
} from "./threadFamilyMap.ts";

const id = (name: string) => ThreadId.make(name);

function member(
  name: string,
  input: {
    readonly parent?: string;
    readonly kind?: "fork" | "subagent";
    readonly root?: string;
    readonly distance?: number;
    readonly start?: number;
    readonly bursts?: OrchestrationV2ThreadFamilyMember["bursts"];
  } = {},
): OrchestrationV2ThreadFamilyMember {
  return {
    id: id(name),
    title: name,
    rootThreadId: id(input.root ?? "root"),
    distance: input.distance ?? 0,
    parentThreadId: input.parent === undefined ? null : id(input.parent),
    relationshipToParent: input.parent === undefined ? null : (input.kind ?? "fork"),
    forkedAtTurn: null,
    startedAt: input.start ?? 0,
    lastActiveAt: input.start ?? 0,
    turnCount: input.bursts?.reduce((sum, [, turns]) => sum + turns, 0) ?? 1,
    bursts: input.bursts ?? [],
  };
}

const talk = (from: string, to: string, count = 1) => ({
  fromThreadId: id(from),
  toThreadId: id(to),
  count,
});

function layout(
  threads: ReadonlyArray<OrchestrationV2ThreadFamilyMember>,
  options: {
    readonly current?: string;
    readonly messages?: ReadonlyArray<ReturnType<typeof talk>>;
    readonly width?: number;
    readonly maxDistance?: number;
    readonly maxHeight?: number;
  } = {},
): ThreadFamilyMap {
  const map = layoutThreadFamily({
    family: { threads, messages: options.messages ?? [] },
    currentThreadId: id(options.current ?? threads[0]!.title),
    width: options.width ?? 720,
    maxDistance: options.maxDistance ?? 3,
    maxHeight: options.maxHeight ?? Number.POSITIVE_INFINITY,
  });
  if (map === null) throw new Error("No layout");
  return map;
}

/** Two levels of forks under a root, with one side of the family much bigger than the other. */
const lopsided = [
  member("root"),
  ...["a", "b", "c"].map((name) => member(name, { parent: "root" })),
  ...Array.from({ length: 6 }, (_, index) => member(`a${index}`, { parent: "a", start: index })),
  ...Array.from({ length: 5 }, (_, index) => member(`a0${index}`, { parent: "a0", start: index })),
];

describe("layoutThreadFamily", () => {
  it.each([260, 440, 720, 1100])("keeps %ipx even, inside and apart from any thread", (width) => {
    for (const { title } of lopsided) {
      const map = layout(lopsided, { current: title, width });
      expect(map.focus.thread.title).toBe(title);
      expect(map.focus.x).toBe(width / 2);
      const forks = map.marks.filter((line) => line.role === "fork");
      const left = forks.filter((line) => line.x < width / 2);
      expect(Math.abs(left.length * 2 - forks.length)).toBeLessThanOrEqual(1);
      expect(new Set(forks.map((line) => line.bottom)).size).toBeLessThanOrEqual(1);
      expect(new Set(forks.map((line) => Math.round(line.x))).size).toBe(forks.length);
      for (const { x } of map.marks) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(width);
      }
      // A folded fork is counted on the thread it is folded into.
      const hidden = map.marks.reduce((sum, line) => sum + line.hiddenForks, 0);
      expect(map.marks.length + hidden).toBe(lopsided.length);
    }
  });

  it("follows messages down to other families, nearest first, without circling back", () => {
    const threads = [
      member("root"),
      member("peer root", { root: "peer root", distance: 1 }),
      member("peer", { parent: "peer root", root: "peer root", distance: 1 }),
      member("far", { root: "far", distance: 2 }),
    ];
    const messages = [talk("root", "peer", 4), talk("far", "peer root"), talk("far", "peer")];
    const map = layout(threads, { messages });
    expect(map.links.map(({ rootThreadId, distance }) => [rootThreadId, distance])).toEqual([
      ["peer root", 1],
      ["far", 2],
    ]);
    const tops = ["root", "peer", "far"].map(
      (name) => map.marks.find((line) => line.thread.title === name)!.top,
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect([...threadFamilyRoute(map.marks, { threads, messages }, id("far"))].sort()).toEqual([
      "far",
      "peer",
      "peer root",
      "root",
    ]);
    expect(layout(threads, { messages, maxDistance: 0 }).marks).toHaveLength(1);
    // Too little height gives up the furthest family first.
    const short = layout(threads, { messages, maxHeight: map.height * 0.5 });
    expect(short.height).toBeLessThanOrEqual(map.height * 0.5);
    expect(short.focus.thread.title).toBe("root");
    expect(short.marks.length).toBeLessThan(map.marks.length);
  });

  it("puts a subagent's family around the thread that started it", () => {
    const map = layout(
      [
        member("root"),
        member("agent", { parent: "root", kind: "subagent" }),
        member("nested", { parent: "agent", kind: "subagent" }),
      ],
      { current: "nested" },
    );
    expect(map.marks.map((line) => line.thread.title)).toEqual(["root"]);
    expect(map.subagents.map((thread) => thread.title)).toEqual(["agent", "nested"]);
  });

  it("draws members whose parent is missing or loops back", () => {
    const threads = [
      member("orphan", { parent: "gone" }),
      member("loop a", { parent: "loop b" }),
      member("loop b", { parent: "loop a" }),
    ];
    for (const { title } of threads) {
      const map = layout(threads, { current: title });
      expect(map.focus.thread.title).toBe(title);
      for (const { path } of map.marks) expect(path).not.toContain("NaN");
    }
  });
});

describe("layoutLiquidThreadFamily", () => {
  const liquid = (
    threads: ReadonlyArray<OrchestrationV2ThreadFamilyMember>,
    options: {
      readonly current?: string;
      readonly messages?: ReadonlyArray<ReturnType<typeof talk>>;
      readonly maxHeight?: number;
    } = {},
  ): ThreadFamilyLiquid | null =>
    layoutLiquidThreadFamily({
      family: { threads, messages: options.messages ?? [] },
      currentThreadId: id(options.current ?? threads[0]!.title),
      width: 320,
      maxDistance: 1,
      maxHeight: options.maxHeight ?? Number.POSITIVE_INFINITY,
    });
  const shownAndFolded = (map: ThreadFamilyLiquid) =>
    map.marks.length + map.marks.reduce((sum, mark) => sum + mark.hiddenForks, 0);

  it("stacks every thread without overlap, around any of them", () => {
    for (const { title } of lopsided) {
      const map = liquid(lopsided, { current: title })!;
      expect(map.focus.thread.title).toBe(title);
      expect(map.marks).toHaveLength(lopsided.length);
      for (const column of Map.groupBy(map.marks, (mark) => mark.x).values()) {
        const bodies = [...column].sort((a, b) => a.top - b.top);
        for (const [index, body] of bodies.entries()) {
          expect(body.bottom).toBeLessThan(map.height);
          expect(body.top).toBeGreaterThanOrEqual((bodies[index - 1]?.bottom ?? 0) - 0.001);
        }
      }
    }
  });

  it("makes a body wide where its turns were dense and thin where it paused", () => {
    const hour = 3600;
    const day = 24 * hour;
    const busy = Array.from({ length: 6 }, (_, index) => [index * hour, 8] as const);
    const later = busy.map(([at, turns]) => [at + 9 * day, turns] as const);
    const { focus } = liquid([member("root", { bursts: [...busy, ...later] })])!;
    const widthAt = (share: number) => {
      const station = Math.round(share * (focus.left.length - 1));
      return focus.left[station]! + focus.right[station]!;
    };
    expect(Math.min(widthAt(0.25), widthAt(0.75))).toBeGreaterThan(widthAt(0.5) + 12);
    // An older server sends no times. The body is still there.
    const plain = liquid([member("root")])!.focus;
    expect(Math.max(...plain.left)).toBeGreaterThan(5);
    expect([...plain.left, ...plain.right, ...plain.heat].every(Number.isFinite)).toBe(true);
  });

  it("folds forks and leaves out families to fit, or gives up", () => {
    const peers = Array.from({ length: 5 }, (_, index) =>
      member(`peer ${index}`, { root: `peer ${index}`, distance: 1 }),
    );
    const threads = [...lopsided, ...peers];
    const messages = peers.map(({ title }, index) => talk("root", title, index + 1));
    const full = liquid(threads, { messages })!;
    expect(full.marks).toHaveLength(threads.length);
    expect(full.marks.find((mark) => mark.thread.title === "peer 4")?.messages).toBe(5);
    for (let maxHeight = 460; maxHeight < full.height; maxHeight += 40) {
      for (const { left, right, heat } of liquid(threads, { messages, maxHeight })!.marks) {
        expect([...left, ...right, ...heat].every(Number.isFinite)).toBe(true);
      }
    }
    const short = liquid(threads, { messages, maxHeight: 460 })!;
    expect(short.height).toBeLessThanOrEqual(460);
    expect(shownAndFolded(short) + short.hiddenFamilies).toBe(threads.length);
    expect(liquid(threads, { messages, maxHeight: 80 })).toBeNull();
  });
});

it("colors a thread like the closest one above it that has a color", () => {
  const family = { threads: lopsided, messages: [] };
  const colors = { a: "teal", a0: "rose" };
  expect(threadFamilyColor(family, colors, id("a00"))).toBe("rose");
  expect(threadFamilyColor(family, colors, id("a1"))).toBe("teal");
  expect(threadFamilyColor(family, colors, id("b"))).toBeUndefined();
});
