import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadFamilyActivityThread } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import { layoutThreadFamily } from "./threadFamilyMap.ts";

const HOUR = 3600;
const START = 1_766_000_400;

function member(
  id: string,
  input: {
    readonly parent?: string;
    readonly kind?: "fork" | "subagent";
    readonly start: number;
    readonly end?: number;
    readonly forkedAt?: number;
  },
): OrchestrationV2ThreadFamilyActivityThread {
  const startedAt = START + input.start * HOUR;
  const turnTimes = [input.start, input.end ?? input.start].map((hour) => START + hour * HOUR);
  return {
    id: ThreadId.make(id),
    title: id,
    parentThreadId: input.parent === undefined ? null : ThreadId.make(input.parent),
    relationshipToParent: input.parent === undefined ? null : (input.kind ?? "fork"),
    startedAt,
    forkedAt: input.forkedAt === undefined ? null : START + input.forkedAt * HOUR,
    forkedAtTurn: input.forkedAt === undefined ? null : 1,
    turns:
      input.kind === "subagent"
        ? []
        : [...new Set(turnTimes)].map((at): readonly [number, number] => [at, 2]),
  };
}

const layout = (threads: ReadonlyArray<OrchestrationV2ThreadFamilyActivityThread>, width = 480) =>
  layoutThreadFamily({
    threads,
    nowSeconds: START + 60 * HOUR,
    width,
    measureLabel: (title) => Math.min(150, title.length * 7),
    formatDay: (time) => `day ${Math.floor(time / 86_400)}`,
  });

describe("layoutThreadFamily", () => {
  it("keeps every stream and name of a crowded family inside the width and off each other", () => {
    const threads = [
      member("root thread", { start: 0, end: 50 }),
      ...Array.from({ length: 14 }, (_, index) =>
        member(`a fork with a long name ${index}`, {
          parent: index % 3 === 2 ? `a fork with a long name ${index - 1}` : "root thread",
          start: 20 + index * 2,
          end: 22 + index * 2,
          forkedAt: 19 + index * 2,
        }),
      ),
    ];
    const map = layout(threads);
    const boxes = map.streams.map((stream) => ({
      from: Math.min(stream.startX, stream.label.x),
      to: Math.max(stream.endX, stream.label.x + stream.label.width),
      y: stream.y,
    }));
    expect(boxes).toHaveLength(threads.length);
    for (const box of boxes) {
      expect(box.from).toBeGreaterThanOrEqual(0);
      expect(box.to).toBeLessThanOrEqual(480);
      expect(
        boxes.filter((other) => other.y === box.y && other.from < box.to && other.to > box.from),
      ).toHaveLength(1);
    }
  });

  it("hangs nested subagents from the stream above them and merges close ones", () => {
    const map = layout([
      member("root", { start: 0, end: 40 }),
      member("agent", { parent: "root", kind: "subagent", start: 10 }),
      member("nested", { parent: "agent", kind: "subagent", start: 10.1 }),
      member("later", { parent: "root", kind: "subagent", start: 30 }),
    ]);
    expect(map.streams.map((stream) => stream.thread.id)).toEqual(["root"]);
    expect(map.subagents.map((group) => group.threads.map((thread) => thread.id))).toEqual([
      ["agent", "nested"],
      ["later"],
    ]);
  });

  it("draws members whose parent is missing, loops back, or started after them", () => {
    const map = layout([
      member("orphan", { parent: "gone", start: 5 }),
      member("orphan agent", { parent: "gone", kind: "subagent", start: 6 }),
      member("older fork", { parent: "younger parent", start: 1, forkedAt: 1 }),
      member("younger parent", { start: 8, end: 9 }),
      member("loop a", { parent: "loop b", start: 3 }),
      member("loop b", { parent: "loop a", start: 4 }),
    ]);
    expect(map.streams).toHaveLength(6);
    for (const stream of map.streams) expect(stream.outline).not.toContain("NaN");
  });
});
