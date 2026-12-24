import * as Schema from "effect/Schema";
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useState } from "react";

import { useLocalStorage, writeLocalStorageValue } from "./useLocalStorage";
import { useResizeDrag } from "./useResizeDrag";
import { useStableCallback } from "./useStableCallback";

// Null while no width is saved, so an unsaved width survives a responsive default changing.
const StoredWidthSchema = Schema.NullOr(Schema.Finite);

/** The host must size itself from this custom property. */
export const RESIZABLE_WIDTH_PROPERTY = "--resizable-width";

export interface UseResizableWidthOptions {
  readonly storageKey: string;
  readonly defaultWidth: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly edge: "left" | "right";
  /**
   * Width of the row the panel shares with a sibling column. While defined,
   * a change is absorbed by the panel so the sibling keeps its width (the app
   * sidebar collapsing widens the panel, not the chat). Pass undefined to stop
   * tracking; the next defined value becomes the new baseline. Not persisted.
   */
  readonly rowWidth?: number | undefined;
}

export interface ResizableWidthHandlers {
  readonly ref: (node: HTMLElement | null) => (() => void) | undefined;
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onLostPointerCapture: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** Uses the current default until a width is chosen; persists on drag end, not every frame. */
export function useResizableWidth(options: UseResizableWidthOptions): {
  readonly width: number;
  readonly setWidth: (width: number) => void;
  readonly handlers: ResizableWidthHandlers;
} {
  const { storageKey, defaultWidth, minWidth, maxWidth, edge, rowWidth } = options;

  const clamp = (value: number): number => {
    if (!Number.isFinite(value)) return defaultWidth;
    return Math.max(minWidth, Math.min(maxWidth, value));
  };

  // Panels that share a key follow each other's drags, in this tab and in others.
  const [storedWidth] = useLocalStorage(storageKey, null, StoredWidthSchema);
  const [rowState, setRowState] = useState({ storageKey, storedWidth, rowWidth, shift: 0 });
  if (rowState.storageKey !== storageKey || rowState.storedWidth !== storedWidth) {
    setRowState({ storageKey, storedWidth, rowWidth, shift: 0 });
  } else if (rowState.rowWidth !== rowWidth) {
    // The unclamped shift stays reversible: reopening the sidebar after a clamp restores the
    // same split.
    setRowState({
      ...rowState,
      rowWidth,
      shift:
        rowWidth !== undefined && rowState.rowWidth !== undefined
          ? rowState.shift + rowWidth - rowState.rowWidth
          : rowState.shift,
    });
  }
  const clampedWidth = clamp((storedWidth ?? defaultWidth) + rowState.shift);
  const restoreWidth = useStableCallback((host: HTMLElement | null) => {
    host?.style.setProperty(RESIZABLE_WIDTH_PROPERTY, `${clampedWidth}px`);
  });
  const currentStorageKey = useStableCallback(() => storageKey);

  const commitWidth = (nextStorageKey: string, nextWidth: number) => {
    // A committed width already includes the row's shift, even when it equals the stored one.
    setRowState((current) => ({ ...current, shift: 0 }));
    // A width storage rejects still applies for this session.
    writeLocalStorageValue(nextStorageKey, nextWidth, null, StoredWidthSchema, {
      keepRejected: true,
    });
  };

  const drag = useResizeDrag<HTMLElement>((event) => {
    const host = event.currentTarget.parentElement;
    // Disable drag transitions through transition-property; the host renders transition-duration.
    host?.style.setProperty("transition-property", "none");
    // The drag commits to the key and width it started from, even if the panel
    // switches keys before the pointer is released.
    const startStorageKey = storageKey;
    const startWidth = clampedWidth;
    return {
      width: startWidth,
      edge,
      bounds: { min: minWidth, max: maxWidth },
      resize(nextWidth) {
        host?.style.setProperty(RESIZABLE_WIDTH_PROPERTY, `${nextWidth}px`);
        return nextWidth;
      },
      finish(finalWidth, moved) {
        if (moved) commitWidth(startStorageKey, finalWidth);
        if (!moved || currentStorageKey() !== startStorageKey) restoreWidth(host);
      },
      cleanup(committed) {
        host?.style.removeProperty("transition-property");
        if (!committed) host?.style.setProperty(RESIZABLE_WIDTH_PROPERTY, `${startWidth}px`);
      },
    };
  });

  // Bounds can change mid-drag (sidebar opens, window narrows), and the render
  // that carries them rewrites the committed width, so re-apply the live pointer position.
  const { refresh } = drag;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reapplies the live drag pointer position to the DOM before paint when the bounds change
  useLayoutEffect(() => refresh({ min: minWidth, max: maxWidth }), [refresh, minWidth, maxWidth]);

  return {
    width: clampedWidth,
    setWidth: (value) => commitWidth(storageKey, clamp(value)),
    handlers: {
      ref: drag.ref,
      onPointerDown: drag.onPointerDown,
      onPointerMove: drag.onPointerMove,
      onPointerUp: drag.onPointerUp,
      onPointerCancel: drag.onPointerCancel,
      onLostPointerCapture: drag.onLostPointerCapture,
    },
  };
}
