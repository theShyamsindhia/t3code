import type { AssetCreateUrlResult, AssetResource } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewOpenInput, PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { mediaFileReference } from "@t3tools/client-runtime/media-reference";
import { DEFAULT_BROWSER_PROFILE_ID } from "@t3tools/contracts/browserProfile";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  type AtomCommandResult,
  mapAtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { resolveAssetUrl } from "~/assets/assetUrls";
import { isPreviewAvailableFor, previewRuntimeFor } from "~/browser/previewRuntime";
import {
  applyPreviewServerSnapshot,
  readThreadPreviewState,
  rememberPreviewUrl,
  setActivePreviewTab,
  updatePreviewServerSnapshot,
} from "~/previewStateStore";
import {
  rightPanelHostRef,
  selectSelectedRightPanelSurface,
  startPanelOpen,
  useRightPanelStore,
} from "~/rightPanelStore";
import { previewBridge } from "~/components/preview/previewBridge";
import { previewRuntimeTabId } from "./previewRuntimeTabId";
import { isLocalServerUrl } from "./browserLinkTarget";
import { resolveLocalServerUrl } from "./browserTargetResolver";

import { resolveBrowserDefaults } from "./browserDefaults";
import { getMessages, msg } from "gt-react";
import { markedTextEnglish, type MarkedText } from "@t3tools/client-runtime/errors";

export const isBrowserPreviewFile = (path: string): boolean => /\.(?:html?|pdf)$/i.test(path);

export class BrowserPreviewUnavailableError extends Schema.TaggedError<BrowserPreviewUnavailableError>()(
  "BrowserPreviewUnavailableError",
  { message: Schema.String },
) {}

export class BrowserSettingsReadError extends Schema.TaggedError<BrowserSettingsReadError>()(
  "BrowserSettingsReadError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [msg("Saved browser settings could not be loaded.")];
  }
}

export const isBrowserSettingsReadError = Schema.is(BrowserSettingsReadError);

export type OpenPreviewMutation<E = unknown> = (input: {
  readonly environmentId: EnvironmentId;
  readonly input: PreviewOpenInput;
}) => Promise<AtomCommandResult<PreviewSessionSnapshot, E>>;

interface OpenUrlInPreviewInput<E> {
  readonly threadRef: ScopedThreadRef;
  readonly url: string;
  readonly openPreview: OpenPreviewMutation<E>;
  readonly profileId?: PreviewOpenInput["profileId"];
  readonly background?: boolean;
  /** From `startPanelOpen`, when the open began before this call. */
  readonly openPanel?: ReturnType<typeof startPanelOpen>;
}

// A second click can arrive before the first open RPC publishes its tab.
const pendingLocalPreviews = new Map<string, Promise<void>>();

export async function openUrlInPreview<E>(
  input: OpenUrlInPreviewInput<E>,
): Promise<AtomCommandResult<void, E | BrowserSettingsReadError>> {
  // Read before any await: a side chat pane that unmounts meanwhile drops its host mapping.
  const threadRef = rightPanelHostRef(input.threadRef);
  // Start before the wait below, so a later page change is noticed.
  const openPanel = input.openPanel ?? startPanelOpen();
  if (!isLocalServerUrl(input.url)) {
    return openUrlInPreviewOnce({ ...input, threadRef, openPanel }, false);
  }
  const key = scopedThreadKey(threadRef);
  while (pendingLocalPreviews.has(key)) await pendingLocalPreviews.get(key);
  const opening = openUrlInPreviewOnce({ ...input, threadRef, openPanel }, true);
  pendingLocalPreviews.set(
    key,
    opening.then(
      () => undefined,
      () => undefined,
    ),
  );
  try {
    return await opening;
  } finally {
    pendingLocalPreviews.delete(key);
  }
}

/** `input.threadRef` is already the thread that hosts the panel. */
async function openUrlInPreviewOnce<E>(
  input: OpenUrlInPreviewInput<E>,
  localServer: boolean,
): Promise<AtomCommandResult<void, E | BrowserSettingsReadError>> {
  const { threadRef } = input;
  const openPanel = input.openPanel ?? startPanelOpen();
  const panelRevision = useRightPanelStore.getState().getUserActionRevision(threadRef);
  const showTab = (tabId: string) => {
    const panel = useRightPanelStore.getState();
    // A slow open must not replace a surface the user selected while waiting.
    if (!input.background && panel.getUserActionRevision(threadRef) === panelRevision) {
      openPanel(() => panel.openBrowser(threadRef, tabId));
    }
  };
  const defaults = await resolveBrowserDefaults().catch(
    (cause: unknown) => new BrowserSettingsReadError({ cause }),
  );
  if (isBrowserSettingsReadError(defaults)) {
    return AsyncResult.failure(Cause.fail(defaults));
  }
  const profileId = input.profileId ?? defaults.profileId;
  const runtime = previewRuntimeFor(threadRef.environmentId);
  const previousActiveTabId = readThreadPreviewState(threadRef).activeTabId;
  // The server changes the active tab, not panel selection; selection changes come from the user.
  const selectedSurface = () =>
    selectSelectedRightPanelSurface(useRightPanelStore.getState().byThreadKey, threadRef)?.id ??
    null;
  const surfaceBeforeOpen = selectedSurface();
  let url = input.url;
  try {
    if (localServer && runtime !== "server")
      url = resolveLocalServerUrl(threadRef.environmentId, input.url);
  } catch (cause) {
    return AsyncResult.failure(Cause.die(cause));
  }
  if (localServer && previewBridge && runtime !== "server") {
    const state = readThreadPreviewState(threadRef);
    const target = new URL(url);
    const existing = [state.snapshot, ...Object.values(state.sessions)].find(
      (session) =>
        session !== null &&
        (session.profileId ?? DEFAULT_BROWSER_PROFILE_ID) === profileId &&
        session.navStatus._tag !== "Idle" &&
        new URL(session.navStatus.url).origin === target.origin,
    );
    if (existing && existing.navStatus._tag !== "Idle") {
      const runtimeTabId = previewRuntimeTabId(threadRef, state.serverEpoch, existing.tabId);
      // A server's root link brings back the page being tested. A deep link
      // explicitly requests navigation; failed pages can retry in the same tab.
      const isRoot =
        target.pathname === "/" &&
        !target.search &&
        !target.hash &&
        !target.username &&
        !target.password;
      try {
        if (!isRoot && existing.navStatus.url !== url) {
          await previewBridge.navigate(runtimeTabId, url);
        } else if (existing.navStatus._tag === "LoadFailed") {
          await previewBridge.refresh(runtimeTabId);
        }
      } catch (cause) {
        return AsyncResult.failure(Cause.die(cause));
      }
      showTab(existing.tabId);
      return AsyncResult.success(undefined);
    }
  }
  const result = await input.openPreview({
    environmentId: threadRef.environmentId,
    input: {
      threadId: threadRef.threadId,
      url,
      viewport: defaults.viewport,
      profileId,
      ...(runtime === undefined
        ? {}
        : { runtime, zoomFactor: defaults.zoomFactor, colorScheme: defaults.appearance }),
    },
  });
  return mapAtomCommandResult(result, (snapshot) => {
    rememberPreviewUrl(threadRef, url);
    if (input.background) {
      updatePreviewServerSnapshot(threadRef, snapshot);
      // Restore focus unless the user picked a tab while opening this one.
      if (
        previousActiveTabId &&
        readThreadPreviewState(threadRef).activeTabId === snapshot.tabId &&
        selectedSurface() === surfaceBeforeOpen
      ) {
        setActivePreviewTab(threadRef, previousActiveTabId);
      }
      return;
    }
    applyPreviewServerSnapshot(threadRef, snapshot);
    showTab(snapshot.tabId);
  });
}

export async function openFileInPreview<AssetError, PreviewError>(input: {
  readonly threadRef: ScopedThreadRef;
  readonly filePath: string;
  readonly workspaceRoot: string | undefined;
  readonly httpBaseUrl: string;
  readonly createAssetUrl: (input: {
    readonly environmentId: EnvironmentId;
    readonly input: { readonly resource: AssetResource };
  }) => Promise<AtomCommandResult<AssetCreateUrlResult, AssetError>>;
  readonly openPreview: OpenPreviewMutation<PreviewError>;
}): Promise<
  AtomCommandResult<
    void,
    AssetError | PreviewError | BrowserPreviewUnavailableError | BrowserSettingsReadError
  >
> {
  if (!isPreviewAvailableFor(input.threadRef.environmentId)) {
    return AsyncResult.failure(
      Cause.fail(
        new BrowserPreviewUnavailableError({
          message: (await getMessages())(
            msg("The integrated browser is unavailable in this runtime."),
          ),
        }),
      ),
    );
  }
  const hostRef = rightPanelHostRef(input.threadRef);
  const openPanel = startPanelOpen();
  const insideWorkspace =
    mediaFileReference(input.filePath, input.workspaceRoot).relativePath !== undefined;
  const assetResult = await input.createAssetUrl({
    environmentId: input.threadRef.environmentId,
    input: {
      resource: {
        _tag: insideWorkspace ? "workspace-file" : "media-file",
        threadId: input.threadRef.threadId,
        path: input.filePath,
      },
    },
  });
  if (assetResult._tag === "Failure") {
    return AsyncResult.failure(assetResult.cause);
  }
  const assetUrl = resolveAssetUrl(input.httpBaseUrl, assetResult.value.relativeUrl);
  if (assetUrl === null) {
    return AsyncResult.failure(
      Cause.die(new Error("The environment returned an invalid asset URL.")),
    );
  }
  // Documents served by the local T3 server are independent tabs, not dev apps.
  return openUrlInPreviewOnce(
    { threadRef: hostRef, url: assetUrl, openPreview: input.openPreview, openPanel },
    false,
  );
}
