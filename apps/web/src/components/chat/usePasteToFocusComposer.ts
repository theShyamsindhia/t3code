import { shouldPasteToFocusComposer } from "./composerFocusRedirect";
import { useEffect } from "react";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { getTerminalFocusOwner } from "../../lib/terminalFocus";
import { isInSideChatPane } from "../../lib/sideChatPane";
import { isPreviewFocused } from "../../lib/previewFocus";
import { useOwnerWindow } from "../../lib/ownerWindow";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ComposerHandleRef } from "../../composerHandleContext";
/**
 * Paste-to-focus: the resting composer blurs on a click into the timeline, so a paste that
 * follows has no editable target and would be dropped. This sends it to the composer instead.
 * The composer's own paste-as-text intent decides whether the text skips auto-attachment.
 */
export function usePasteToFocusComposer(
  activeThreadId: ThreadId | null,
  composerRef: ComposerHandleRef,
) {
  const view = useOwnerWindow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches a window paste capture listener that routes stray pastes into the composer
  useEffect(() => {
    if (!activeThreadId) return;
    const handler = (event: ClipboardEvent) => {
      if (isCommandPaletteOpen(view) || isInSideChatPane(event.target)) return;
      if (getTerminalFocusOwner(view.document) !== null || isPreviewFocused(view.document)) return;
      if (composerRef.current?.isModelPickerOpen()) return;
      const clipboardData = event.clipboardData;
      if (clipboardData === null || !shouldPasteToFocusComposer(event)) return;
      if (
        composerRef.current?.pasteTextAtEnd(clipboardData, {
          bypassAutoAttachment: false,
          trusted: event.isTrusted,
        })
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    view.addEventListener("paste", handler, true);
    return () => {
      view.removeEventListener("paste", handler, true);
    };
  }, [activeThreadId, composerRef, view]);
}
