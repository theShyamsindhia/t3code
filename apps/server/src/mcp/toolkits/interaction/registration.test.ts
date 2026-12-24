import { expect, it } from "@effect/vitest";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";

import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const declaredFailure = (result: McpSchema.CallToolResult) => {
  const text = result.content[0];
  return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;
};

const scope: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("interaction-registration"),
  requestNamespace: "interaction-registration",
  thread: {
    threadId: ThreadId.make("interaction-registration"),
    providerSessionId: "interaction-registration",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  issuedAt: 0,
  capabilities: new Set(["orchestration"]),
};

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "interaction-registration", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "interaction-registration", version: "1" },
  },
  getClient: Effect.die("unused"),
});

it.effect(
  "makes shared spaces available through the production registration and checks the caller",
  () =>
    Effect.gen(function* () {
      const server = yield* McpServer.McpServer;
      const result = yield* server
        .callTool({
          name: "t3_interaction_present",
          arguments: {
            title: "Compare",
            prompt: "What matters?",
            groups: [{ id: "keep", label: "Keep" }],
            items: [
              { id: "a", label: "A", detail: "First", groupId: null, emphasis: false },
              { id: "b", label: "B", detail: "Second", groupId: null, emphasis: false },
            ],
          },
        })
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, {
            ...scope,
            capabilities: new Set<never>(),
          }),
          Effect.provideService(McpSchema.McpServerClient, client),
        );
      expect(declaredFailure(result)).toMatchObject({ code: "capability_denied" });
    }).pipe(
      Effect.provide(
        McpHttpServer.layerInteractionToolkit.pipe(
          Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
          Layer.provide(Layer.mock(ThreadManagement.ThreadManagementService)({})),
        ),
      ),
    ),
);

it.effect(
  "makes inline widgets available through the production registration and checks the caller",
  () =>
    Effect.gen(function* () {
      const server = yield* McpServer.McpServer;
      const result = yield* server
        .callTool({
          name: "t3_widget_present",
          arguments: {
            title: "Compare",
            description: "Choose a value",
            html: "<input type='range'>",
            height: 200,
          },
        })
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, {
            ...scope,
            capabilities: new Set<never>(),
          }),
          Effect.provideService(McpSchema.McpServerClient, client),
        );
      expect(declaredFailure(result)).toMatchObject({ code: "capability_denied" });
    }).pipe(
      Effect.provide(
        McpHttpServer.layerInteractionToolkit.pipe(
          Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
          Layer.provide(Layer.mock(ThreadManagement.ThreadManagementService)({})),
        ),
      ),
    ),
);
