import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useState, useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";

import { useComposerDraftStore, type DraftId } from "../../composerDraftStore";
import { minuteTick } from "@t3tools/client-runtime/clock";
import {
  arrangeDock,
  dockHeat,
  dockKeysByWarmth,
  dockKeysInOrder,
  dockSteps,
  dockThreadChat,
  EMPTY_DOCK_ARRANGEMENT,
  holdDock,
} from "./conversationDockOrder";

/** The start of the current hour: cooling is slow, so the dock need not render every minute. */
const readHour = () => `${minuteTick.getSnapshot().slice(0, 13)}:00:00.000Z`;
const useNowHour = () => useSyncExternalStore(minuteTick.subscribe, readHour, readHour);

/** Arranges the dock's Working view, with drafts among the chats. Null while it is not shown. */
export function useConversationDockOrder(input: {
  readonly enabled: boolean;
  /** Someone is pointing at, dragging or previewing a pill, so none may move. */
  readonly held: boolean;
  readonly threadKeys: readonly string[];
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly draftIds: readonly DraftId[];
}) {
  const [arrangement, setArrangement] = useState(EMPTY_DOCK_ARRANGEMENT);
  const draftCreatedAt = useComposerDraftStore(
    useShallow((store) =>
      input.draftIds.map((id) => store.draftThreadsByThreadKey[id]?.createdAt ?? ""),
    ),
  );
  const hour = useNowHour();
  if (!input.enabled) return null;
  const chats = [
    ...input.draftIds.map((id, index) => ({
      key: `draft:${id}`,
      live: false,
      activeAt: draftCreatedAt[index] ?? "",
    })),
    ...input.threadKeys.flatMap((key) => {
      const thread = input.threadByKey.get(key);
      return thread === undefined ? [] : [dockThreadChat(key, thread)];
    }),
  ];
  const keysByWarmth = dockKeysByWarmth(chats);
  const next = (input.held ? holdDock : arrangeDock)(arrangement, keysByWarmth);
  const keys = dockKeysInOrder(next);
  // Compared by content, since thread shells update far more often than the order changes.
  if (
    next.center !== arrangement.center ||
    keys.join("\n") !== dockKeysInOrder(arrangement).join("\n")
  ) {
    setArrangement(next);
  }
  const heat = new Map(chats.map((chat) => [chat.key, dockHeat(chat, hour)]));
  return { keys, keysByWarmth, heat, steps: dockSteps(next), centerKey: next.center };
}
