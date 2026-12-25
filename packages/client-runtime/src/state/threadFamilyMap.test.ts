import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadFamilyMember } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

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
    turnCount: 1,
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
      const forks = map.lines.filter((line) => line.role === "fork");
      const left = forks.filter((line) => line.x < width / 2);
      expect(Math.abs(left.length * 2 - forks.length)).toBeLessThanOrEqual(1);
      expect(new Set(forks.map((line) => line.bottom)).size).toBeLessThanOrEqual(1);
      expect(new Set(forks.map((line) => Math.round(line.x))).size).toBe(forks.length);
      for (const { x } of map.lines) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(width);
      }
      // A folded fork is counted on the thread it is folded into.
      const hidden = map.lines.reduce((sum, line) => sum + line.hiddenForks, 0);
      expect(map.lines.length + hidden).toBe(lopsided.length);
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
      (name) => map.lines.find((line) => line.thread.title === name)!.top,
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect([...threadFamilyRoute(map, { threads, messages }, id("far"))].sort()).toEqual([
      "far",
      "peer",
      "peer root",
      "root",
    ]);
    expect(layout(threads, { messages, maxDistance: 0 }).lines).toHaveLength(1);
    // Too little height gives up the furthest family first.
    const short = layout(threads, { messages, maxHeight: map.height * 0.5 });
    expect(short.height).toBeLessThanOrEqual(map.height * 0.5);
    expect(short.focus.thread.title).toBe("root");
    expect(short.lines.length).toBeLessThan(map.lines.length);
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
    expect(map.lines.map((line) => line.thread.title)).toEqual(["root"]);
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
      for (const { path } of map.lines) expect(path).not.toContain("NaN");
    }
  });
});

it("colors a thread like the closest one above it that has a color", () => {
  const family = { threads: lopsided, messages: [] };
  const colors = { a: "teal", a0: "rose" };
  expect(threadFamilyColor(family, colors, id("a00"))).toBe("rose");
  expect(threadFamilyColor(family, colors, id("a1"))).toBe("teal");
  expect(threadFamilyColor(family, colors, id("b"))).toBeUndefined();
});
