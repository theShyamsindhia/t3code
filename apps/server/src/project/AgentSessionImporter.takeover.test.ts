import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2ServerCommand,
} from "@t3tools/contracts/orchestrationV2";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionMaintenance from "../orchestration-v2/ProjectionMaintenance.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadCommandExecutor from "../orchestration-v2/ThreadCommandExecutor.ts";
import * as ProviderSessionRuntime from "../persistence/ProviderSessionRuntime.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AgentSessionImporter from "./AgentSessionImporter.ts";
import * as AgentSessionScanner from "./AgentSessionScanner.ts";
import * as ProjectService from "./ProjectService.ts";

const projectId = ProjectId.make("agent-session-import-project");

it.effect(
  "imports once, preserves native resume binding, and archives the preview on takeover",
  () => {
    const providerInstanceId = ProviderInstanceId.make("codex");
    const providerSessionId = "native-codex-thread";
    const threadId = ThreadId.make(`import:${providerInstanceId}:${providerSessionId}`);
    const writes: Array<ReadonlyArray<OrchestrationV2DomainEvent>> = [];
    const upserts: Array<unknown> = [];
    const recorded: Array<unknown> = [];
    const commands: Array<OrchestrationV2ServerCommand> = [];
    const previewId = ThreadId.make(`external:codex:${providerInstanceId}:${providerSessionId}`);
    let imported = false;
    const scanner = AgentSessionScanner.AgentSessionScanner.of({
      scan: Effect.succeed({ candidates: [], scannedAt: "2026-09-01T10:01:00.000Z" }),
      recentThreads: () =>
        Stream.succeed({
          _tag: "Importable",
          source: {
            provider: "codex",
            providerInstanceId,
            providerSessionId,
            filePath: "/tmp/native-codex-thread.jsonl",
            size: 100,
            mtimeMs: 2,
            device: 3,
            inode: 4,
            birthtimeMs: 1,
          },
          worktree: null,
          thread: {
            source: "codex",
            providerInstanceId,
            providerSessionId,
            title: "Imported thread",
            model: "gpt-5.4",
            createdAt: "2026-09-01T10:00:00.000Z",
            updatedAt: "2026-09-01T10:01:00.000Z",
            omittedMessageCount: 0,
            messages: [
              { role: "user", text: "Fix it", createdAt: "2026-09-01T10:00:00.000Z" },
              { role: "assistant", text: "Fixed", createdAt: "2026-09-01T10:01:00.000Z" },
            ],
          },
        }),
    });
    const layerTest = AgentSessionImporter.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(AgentSessionScanner.AgentSessionScanner, scanner),
          Layer.mock(ProjectService.ProjectService)({
            getById: () =>
              Effect.succeedSome({ id: projectId, workspaceRoot: "/workspace/project" } as never),
          }),
          Layer.mock(Orchestrator.OrchestratorV2)({
            getThreadRecords: (id) =>
              id === previewId
                ? Effect.succeed({ thread: { id, projectId, deletedAt: null } } as never)
                : imported
                  ? Effect.succeed({
                      thread: {
                        id: threadId,
                        projectId,
                        historyOrigin: "v1_import",
                        deletedAt: null,
                      },
                      runs: [],
                      messages: [
                        { role: "user", text: "Fix it" },
                        { role: "assistant", text: "Fixed" },
                      ],
                    } as never)
                  : Effect.fail(new Orchestrator.OrchestratorProjectionError({ threadId })),
            dispatch: (command) =>
              Effect.sync(() => {
                commands.push(command);
                return { persistedEventIds: [] } as never;
              }),
          }),
          Layer.mock(EventSink.EventSinkV2)({
            write: (input) =>
              Effect.sync(() => {
                writes.push(input.events);
                imported = true;
                return input.events as never;
              }),
          }),
          Layer.mock(ProviderSessionRuntime.ProviderSessionRuntimeRepository)({
            list: () => Effect.succeed([]),
            upsert: (input) => Effect.sync(() => void upserts.push(input)),
            recordImportedTranscript: (input) => Effect.sync(() => void recorded.push(input)),
          }),
          IdAllocator.layer,
          ServerSettings.layerTest(),
          Layer.mock(ProviderAdapterRegistry.ProviderAdapterRegistryV2)({}),
          Layer.mock(ProjectionMaintenance.ProjectionMaintenanceV2)({
            purgeDeletedThread: () => Effect.succeed(0),
          }),
          ThreadCommandExecutor.layer,
        ),
      ),
    );

    return Effect.gen(function* () {
      const importer = yield* AgentSessionImporter.AgentSessionImporter;
      expect(yield* importer.importRecentAgentThreads({ projectId })).toEqual({
        importedCount: 1,
        skippedCount: 0,
      });
      expect(yield* importer.importRecentAgentThreads({ projectId })).toEqual({
        importedCount: 0,
        skippedCount: 0,
      });

      expect(writes).toHaveLength(1);
      expect(writes[0]?.map((event) => event.type)).toEqual([
        "thread.created",
        "message.updated",
        "turn-item.updated",
        "message.updated",
        "turn-item.updated",
        "provider-thread.updated",
      ]);
      const created = writes[0]?.find((event) => event.type === "thread.created");
      const providerThread = writes[0]?.find((event) => event.type === "provider-thread.updated");
      expect(created?.payload).toMatchObject({
        id: threadId,
        activeProviderThreadId: providerThread?.payload.id,
        historyOrigin: "v1_import",
      });
      expect(providerThread?.payload).toMatchObject({
        appThreadId: threadId,
        nativeThreadRef: {
          driver: "codex",
          nativeId: providerSessionId,
          strength: "strong",
        },
      });
      expect(
        writes[0]
          ?.filter((event) => event.type === "message.updated")
          .map((event) => event.payload.text),
      ).toEqual(["Fix it", "Fixed"]);
      // Re-importing an owned session re-asserts its runtime binding (upserts ignore conflicts).
      expect(upserts).toHaveLength(2);
      expect(upserts).toEqual(
        Array.from({ length: 2 }, () =>
          expect.objectContaining({
            threadId,
            providerInstanceId,
            resumeCursor: { threadId: providerSessionId },
          }),
        ),
      );
      expect(recorded).toHaveLength(2);
      expect(
        yield* importer.importRecentAgentThreads({ projectId, takeOverThreadId: previewId }),
      ).toEqual({
        importedCount: 0,
        skippedCount: 0,
        threadId,
      });
      expect(writes).toHaveLength(1);
      expect(commands).toEqual([
        expect.objectContaining({ type: "thread.unsettle", threadId }),
        expect.objectContaining({ type: "thread.archive", threadId: previewId }),
      ]);
    }).pipe(Effect.provide(layerTest.pipe(Layer.provideMerge(NodeCrypto.layerSecureRandom))));
  },
);
