import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { DesktopActivitySnapshot } from "@t3tools/contracts/ipc";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react";
import { useEffect } from "react";

import { buildDesktopActivitySnapshot } from "../../desktopActivity";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { environmentShell } from "../../state/shell";

// String equality keeps message-only shell updates from rerendering or sending IPC.
const activityAtom = Atom.make((get) =>
  JSON.stringify(
    buildDesktopActivitySnapshot(
      get(environmentSummaries.environmentIdsAtom).map((environmentId) => ({
        environmentId,
        label:
          get(environmentPresentations.presentationAtom(environmentId))?.entry.target.label ?? "",
        shell: get(environmentShell.stateValueAtom(environmentId)),
      })),
    ),
  ),
);

export function DesktopActivityCoordinator() {
  const snapshot = useAtomValue(activityAtom);
  const navigate = useNavigate();
  const gt = useGT();
  const unnamedEnvironment = gt`Environment`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the activity snapshot to the native macOS activity panel and Dock menu
  useEffect(() => {
    const value: DesktopActivitySnapshot = JSON.parse(snapshot);
    const threads = value.threads.map((thread) =>
      thread.environment === "" ? { ...thread, environment: unnamedEnvironment } : thread,
    );
    void window.desktopBridge?.setActivitySnapshot?.({ ...value, threads }).catch(() => undefined);
  }, [snapshot, unnamedEnvironment]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for thread picks from the native activity panel while mounted
  useEffect(() => {
    const unsubscribe = window.desktopBridge?.onActivityOpenThread?.((params) => {
      void navigate({ to: "/$environmentId/$threadId", params });
    });
    return unsubscribe;
  }, [navigate]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the native activity panel when the app shell unmounts
  useEffect(
    () => () => {
      void window.desktopBridge?.setActivitySnapshot?.(null).catch(() => undefined);
    },
    [],
  );
  return null;
}
