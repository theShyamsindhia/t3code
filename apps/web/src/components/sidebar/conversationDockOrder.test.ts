import { describe, expect, it } from "vite-plus/test";

import {
  arrangeDock,
  dockHeat,
  dockKeysByWarmth,
  dockKeysInOrder,
  EMPTY_DOCK_ARRANGEMENT,
  holdDock,
} from "./conversationDockOrder";

const arrange = (warmth: string, previous = EMPTY_DOCK_ARRANGEMENT) =>
  arrangeDock(previous, [...warmth]);
const strip = (arrangement: ReturnType<typeof arrange>) => dockKeysInOrder(arrangement).join("");

describe("dock order", () => {
  it("puts live chats first, then the most recently active", () => {
    const chat = (key: string, activeAt: string, live = false) => ({ key, activeAt, live });
    expect(
      dockKeysByWarmth([
        chat("yesterday", "2026-12-23T10:00:00.000Z"),
        chat("just now", "2026-12-24T10:00:00.000Z"),
        chat("running since last week", "2026-12-17T10:00:00.000Z", true),
      ]),
    ).toEqual(["running since last week", "just now", "yesterday"]);
  });

  it("cools from the middle outward on both sides", () => {
    expect(strip(arrange("abcdefg"))).toBe("gecabdf");
  });

  it("moves only the pills between a chat that warms up and the middle", () => {
    const before = arrange("abcdefg");
    expect(strip(before)).toBe("gecabdf");
    // g comes in from the left; the right side does not move.
    expect(strip(arrange("gabcdef", before))).toBe("ecagbdf");
  });

  it("evens out the sides once one runs well ahead", () => {
    let dock = arrange("abcde");
    for (const warmth of ["cabde", "ecabd", "wecabd", "xwecabd", "yxwecabd"]) {
      dock = arrange(warmth, dock);
      expect(Math.abs(dock.left.length - dock.right.length)).toBeLessThanOrEqual(2);
      expect(new Set([dock.center, ...dock.left, ...dock.right])).toEqual(new Set(warmth));
    }
  });

  it("holds every pill in place, closing gaps and adding new chats at the ends", () => {
    const before = arrange("abcdefg");
    expect(strip(holdDock(before, [..."gabcdef"]))).toBe(strip(before));
    expect(strip(holdDock(before, [..."abdefg"]))).toBe("geabdf");
    expect(strip(holdDock(before, [..."bcdefg"]))).toBe("gecbdf");
    expect(strip(holdDock(before, [..."nabcdefg"]))).toBe("gecabdfn");
  });

  it("cools through distinct levels and stays hot while live", () => {
    const now = "2026-12-24T12:00:00.000Z";
    const heat = (activeAt: string, live = false) => dockHeat({ key: "chat", activeAt, live }, now);
    expect(
      [
        "2026-12-24T12:00",
        "2026-12-24T10:00",
        "2026-12-23T12:00",
        "2026-12-17T12:00",
        "2026-11-01T12:00",
      ].map((at) => heat(`${at}:00.000Z`)),
    ).toEqual([5, 4, 2, 1, 0]);
    expect(heat("2026-11-01T12:00:00.000Z", true)).toBe(5);
  });
});
