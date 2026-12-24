import type {
  ChatWidgetPresentation,
  InteractionPresentation,
} from "@t3tools/contracts/interaction";
import * as Effect from "effect/Effect";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { readCaller, assertLiveCaller } from "./threadAccess.ts";

/** The provider's persisted tool call is the presentation; no second copy of chat state. */
export const present = Effect.fn("InteractionMcpService.present")(function* (
  input: InteractionPresentation,
) {
  const caller = yield* readCaller();
  yield* assertLiveCaller(caller);
  const { scope } = caller;
  yield* McpInvocationContext.requireThreadScope(scope, "t3_interaction_present");
  return {
    message:
      "This presentation is available in Shared space on T3 web and desktop. Finish your turn and let the user respond; do not poll. Their arrangement and notes arrive as a normal message. Also summarize the choices in your reply so clients without the panel can answer in text.",
    title: input.title,
  };
});

export const presentWidget = Effect.fn("InteractionMcpService.presentWidget")(function* (
  input: ChatWidgetPresentation,
) {
  const caller = yield* readCaller();
  yield* assertLiveCaller(caller);
  const { scope } = caller;
  yield* McpInvocationContext.requireThreadScope(scope, "t3_widget_present");
  return {
    title: input.title,
    message:
      "The widget is available inline in this chat and in the right-side Canvas on T3 web and desktop. Finish your turn; do not poll. Only the user's explicit Send reply sends a response. Also describe the interaction in text for clients without widgets. Each call creates a separate widget in history.",
  };
});
