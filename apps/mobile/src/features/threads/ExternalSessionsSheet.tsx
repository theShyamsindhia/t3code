import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ExternalSessionCandidate } from "@t3tools/contracts/agentSessions";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";
import { T, useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { connectionAtomRuntime } from "../../connection/runtime";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../../components/ui/Button";

const externalSessions = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "external-sessions",
  tag: WS_METHODS.externalSessions,
});
type Scan = {
  environmentId: EnvironmentId;
  label: string;
  candidates: readonly ExternalSessionCandidate[];
  selected: readonly ThreadId[];
  error: string | null;
};

/** Sync is a user action, so the scan starts in `open`, never in an effect. */
export function useExternalSessionsSheet(
  environments: readonly { environmentId: EnvironmentId; label: string }[],
) {
  const gt = useGT();
  const manage = useAtomCommand(externalSessions, { reportFailure: false });
  const [visible, setVisible] = useState(false);
  const [scans, setScans] = useState<Scan[]>([]);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const open = async () => {
    const request = ++generation.current;
    setVisible(true);
    setBusy(true);
    setScans([]);
    const results = await Promise.all(
      environments.map(async (environment): Promise<Scan> => {
        const result = await manage({ environmentId: environment.environmentId, input: {} });
        const candidates = result._tag === "Success" ? result.value.candidates : [];
        return {
          environmentId: environment.environmentId,
          label: environment.label,
          candidates,
          selected: candidates.filter((c) => c.tracked).map((c) => c.threadId),
          error: result._tag === "Success" ? null : gt`Could not scan. Reopen Sync to try again.`,
        };
      }),
    );
    if (request !== generation.current) return;
    setScans(results);
    setBusy(false);
  };
  const close = () => {
    generation.current += 1;
    setVisible(false);
  };
  const save = async () => {
    setBusy(true);
    let failed = false;
    for (const scan of scans) {
      if (scan.error) continue;
      const result = await manage({
        environmentId: scan.environmentId,
        input: { threadIds: scan.selected },
      });
      if (result._tag !== "Success") {
        failed = true;
        setScans((items) =>
          items.map((item) =>
            item.environmentId === scan.environmentId
              ? { ...item, error: gt`Could not save. Reopen Sync to try again.` }
              : item,
          ),
        );
      }
    }
    setBusy(false);
    if (!failed) close();
  };
  const count = scans.reduce((total, scan) => total + scan.selected.length, 0);
  const sheet = visible ? (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy || scans.length === 0) close();
      }}
    >
      <View className="flex-1 items-center justify-center bg-backdrop px-6">
        <View className="max-h-[80%] w-full max-w-md gap-4 rounded-3xl bg-screen p-6">
          <Text accessibilityRole="header" className="text-xl font-t3-semibold">
            <T>Sync conversations</T>
          </Text>
          <Text className="text-sm text-foreground-secondary">
            <T>
              Choose which Codex and Claude Code chats to show in T3. Only selected chats refresh
              automatically. Uncheck a chat to archive its preview.
            </T>
          </Text>
          <ScrollView className="grow-0" contentContainerStyle={{ gap: 12 }}>
            {busy && scans.length === 0 ? (
              <Text>
                <T>Looking for conversations…</T>
              </Text>
            ) : null}
            {!busy && scans.length === 0 ? (
              <Text>
                <T>Connect an environment to find conversations.</T>
              </Text>
            ) : null}
            {scans.map((scan) => (
              <View key={scan.environmentId} className="gap-2">
                {scans.length > 1 ? <Text className="font-t3-semibold">{scan.label}</Text> : null}
                {scan.error ? (
                  <Text accessibilityRole="alert" className="text-danger-foreground">
                    {scan.error}
                  </Text>
                ) : null}
                {!scan.error && scan.candidates.length === 0 ? (
                  <Text>
                    <T>No recent external conversations found.</T>
                  </Text>
                ) : null}
                {scan.candidates.map((candidate) => (
                  <Pressable
                    key={candidate.threadId}
                    accessibilityRole="checkbox"
                    accessibilityState={{
                      checked: scan.selected.includes(candidate.threadId),
                      disabled: busy || scan.error !== null,
                    }}
                    disabled={busy || scan.error !== null}
                    className="flex-row items-center gap-3 py-2"
                    onPress={() =>
                      setScans((items) =>
                        items.map((item) =>
                          item.environmentId === scan.environmentId
                            ? {
                                ...item,
                                selected: item.selected.includes(candidate.threadId)
                                  ? item.selected.filter((id) => id !== candidate.threadId)
                                  : [...item.selected, candidate.threadId],
                              }
                            : item,
                        ),
                      )
                    }
                  >
                    <Text>{scan.selected.includes(candidate.threadId) ? "☑" : "☐"}</Text>
                    <View className="min-w-0 flex-1">
                      <Text numberOfLines={2}>{candidate.title}</Text>
                      <Text className="text-xs text-foreground-secondary">
                        {candidate.projectTitle} ·{" "}
                        {candidate.source === "codex" ? "Codex" : "Claude Code"} ·{" "}
                        {new Date(candidate.updatedAt).toLocaleDateString()}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ))}
          </ScrollView>
          <View className="flex-row justify-end gap-3">
            <Button label={gt`Cancel`} disabled={busy && scans.length > 0} onPress={close} />
            <Button
              tone="primary"
              label={busy && scans.length > 0 ? gt`Saving…` : gt`Track selected (${{ count }})`}
              disabled={busy || !scans.some((scan) => !scan.error)}
              onPress={() => void save()}
            />
          </View>
        </View>
      </View>
    </Modal>
  ) : null;
  return { open: () => void open(), sheet };
}
