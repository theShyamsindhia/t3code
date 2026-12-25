import type { useChatCanvas } from "./ChatCanvasContext";

type Canvas = Pick<NonNullable<ReturnType<typeof useChatCanvas>>, "container" | "layout">;

/** Clears the message ticks at the window's edge. */
const LEFT = 60;
const CHAT_GAP = 28;
const MIN_WIDTH = 240;
const MAX_WIDTH = 540;
const VERTICAL_CLEARANCE = 120;

/** Where the family fits beside the chat; null when the chat, a wide preview or a player needs it. */
export function resolveThreadFamilyStrip({ container, layout }: Canvas) {
  const right = Math.min(layout.chat.left, layout.htmlPreview.left) - CHAT_GAP;
  const width = Math.min(MAX_WIDTH, Math.floor(right - LEFT));
  const maxHeight = container.height - VERTICAL_CLEARANCE;
  if (width < MIN_WIDTH || maxHeight <= 0 || layout.overlapsChat) return null;
  if (layout.frame !== null && layout.frame.x < right) return null;
  // Beside the messages it belongs to, not alone at the far edge of a very wide window.
  return { left: right - width, width, maxHeight };
}
