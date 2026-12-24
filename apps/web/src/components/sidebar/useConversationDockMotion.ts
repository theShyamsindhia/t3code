import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { observeResize } from "~/lib/observeResize";

const GLIDE_MS = 260;
/** `--dock-strip-fade` in px, where the open chat sticks. */
const STICK_INSET = 12;

const pillSlots = (list: HTMLElement) =>
  Array.from(list.querySelectorAll<HTMLElement>(":scope > [data-thread-item]"));

const slotOf = (list: HTMLElement, key: string) =>
  list
    .querySelector<HTMLElement>(`[data-conversation-dock-row="${globalThis.CSS.escape(key)}"]`)
    ?.closest<HTMLElement>("[data-thread-item]") ?? null;

/** Where each slot sits in the list. The open chat sticks to the strip's edge, so unstick it to read. */
function readSlots(list: HTMLElement) {
  list.setAttribute("data-dock-measuring", "");
  const slots = new Map(
    pillSlots(list).map((slot) => [slot, { left: slot.offsetLeft, width: slot.offsetWidth }]),
  );
  list.removeAttribute("data-dock-measuring");
  return slots;
}

/**
 * Keeps the warmest chat in the middle of the strip. Pills glide to a new place in one move, scroll
 * included, so the eye can follow them.
 */
export function useConversationDockMotion(input: {
  readonly listRef: RefObject<HTMLUListElement | null>;
  /** Null outside the Working view, which keeps its own scroll position. */
  readonly keys: readonly string[] | null;
  readonly centerKey: string | null;
  /** Pills stay put while held; the strip returns to the middle afterwards. */
  readonly held: boolean;
  /** Changes when the strip shows other chats, which should not glide in. */
  readonly viewKey: string;
}) {
  const { listRef, centerKey, held, viewKey } = input;
  const slotsRef = useRef<ReturnType<typeof readSlots>>(new Map());
  const centeredAtRef = useRef<number | null>(null);
  const shownRef = useRef<string | null>(null);

  const settle = useStableCallback((options: { glide: boolean; center: boolean }) => {
    const list = listRef.current;
    const scroller = list?.closest<HTMLElement>("[data-conversation-dock-scroll]");
    if (!list || !scroller || centerKey === null) return;
    const before = slotsRef.current;
    const scrollBefore = scroller.scrollLeft;
    const after = readSlots(list);
    slotsRef.current = after;
    const center = slotOf(list, centerKey);
    const middle = center ? after.get(center) : undefined;
    if (options.center && middle) {
      scroller.scrollLeft = middle.left + middle.width / 2 - scroller.clientWidth / 2;
      centeredAtRef.current = scroller.scrollLeft;
    }
    if (!options.glide || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const isOpen = (slot: HTMLElement) => slot.querySelector('[aria-current="page"]') !== null;
    // The open chat sticks to the strip's edges.
    const shownAt = (slot: HTMLElement, at: number, width: number) =>
      isOpen(slot)
        ? Math.min(scroller.clientWidth - width - STICK_INSET, Math.max(STICK_INSET, at))
        : at;
    for (const [slot, place] of after) {
      const { left, width } = place;
      const from = before.get(slot);
      if (!from) {
        slot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: GLIDE_MS, easing: "ease-out" });
        continue;
      }
      const x = shownAt(slot, left - scroller.scrollLeft, width);
      const shift = shownAt(slot, from.left - scrollBefore, from.width) - x;
      const onScreen = (at: number) => at + width > 0 && at < scroller.clientWidth;
      if (Math.abs(shift) < 1 || (!onScreen(x) && !onScreen(x + shift))) continue;
      slot.animate([{ transform: `translateX(${shift}px)` }, { transform: "translateX(0)" }], {
        duration: GLIDE_MS,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
    }
  });

  const order = input.keys?.join("\n") ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls and animates the strip's DOM to the committed order, which only layout can measure
  useLayoutEffect(() => {
    if (order === null) {
      shownRef.current = null;
      return;
    }
    const glide = shownRef.current === viewKey;
    shownRef.current = viewKey;
    settle({ glide, center: !held || !glide });
  }, [held, order, settle, viewKey]);

  const shown = order !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-centers the strip when the window or a retitled pill changes its size
  useEffect(() => {
    const list = listRef.current;
    const scroller = list?.closest<HTMLElement>("[data-conversation-dock-scroll]");
    if (!shown || !list || !scroller) return;
    const onResize = () =>
      settle({
        glide: false,
        // Someone who scrolled off to look around stays where they are.
        center:
          centeredAtRef.current === null ||
          Math.abs(scroller.scrollLeft - centeredAtRef.current) < 2,
      });
    const stopList = observeResize(list, onResize);
    const stopScroller = observeResize(scroller, onResize);
    return () => {
      stopList();
      stopScroller();
    };
  }, [listRef, settle, shown]);
}
