import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const snapshotOf = (theme: string, appearanceMode: "light" | "dark" = "light") => ({
  theme,
  resolvedTheme: appearanceMode,
  systemDark: false,
  followSystem: false,
  appearanceMode,
  themeHalves: null,
  glassStyle: "regular" as const,
});

// The palette store follows published environment themes through app state, whose module graph
// needs React and the real desktop bridge. These tests stub both, so keep that graph out.
vi.mock("../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    primaryServerEnvironmentThemesAtom: Atom.make([]),
    themeServerEnvironmentThemesAtom: Atom.make([]),
  };
});
// Theme backgrounds load assets through the connection runtime; these tests never set one.
vi.mock("../themeBackground", () => ({ applyThemeBackground: () => undefined }));
vi.mock("../rpc/atomRegistry", async () => {
  const { AtomRegistry } = await import("effect/reactivity");
  return { appAtomRegistry: AtomRegistry.make(), subscribeAtomChanges: () => () => undefined };
});

function createStorage(overrides: Partial<Storage> = {}): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.doUnmock("react");
  vi.resetModules();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("theme failure handling", () => {
  it("preserves exact storage causes and operation context", async () => {
    const readCause = new Error("storage read blocked");
    const writeCause = new Error("storage quota exceeded");
    vi.stubGlobal("window", {
      localStorage: createStorage({
        getItem: () => {
          throw readCause;
        },
        setItem: () => {
          throw writeCause;
        },
      }),
    });

    const { readThemePreference, ThemeStorageError, writeThemePreference } =
      await import("./useTheme");

    try {
      readThemePreference();
      expect.unreachable("expected the theme read to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ThemeStorageError);
      expect(error).toMatchObject({
        operation: "read",
        storageKey: "t3code:theme",
        cause: readCause,
      });
    }

    try {
      writeThemePreference("dark");
      expect.unreachable("expected the theme write to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ThemeStorageError);
      expect(error).toMatchObject({
        operation: "write",
        storageKey: "t3code:theme",
        theme: "dark",
        cause: writeCause,
      });
    }
  });

  it("reads the persisted T3 Chat theme preference", async () => {
    vi.stubGlobal("window", {
      localStorage: createStorage({
        getItem: () => "t3-chat",
      }),
    });

    const { readThemePreference } = await import("./useTheme");

    expect(readThemePreference()).toBe("t3-chat");
  });

  it("preserves desktop sync causes and retries after a failed cosmetic sync", async () => {
    const cause = new Error("desktop IPC unavailable");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const setTheme = vi.fn().mockRejectedValue(cause);
    vi.stubGlobal("window", { desktopBridge: { setTheme } });

    const { DesktopThemeSyncError, syncDesktopTheme, syncDesktopThemePreference } =
      await import("./useTheme");

    const error = await syncDesktopThemePreference({ setTheme }, "dark").then(
      () => undefined,
      (failure: unknown) => failure,
    );
    expect(error).toBeInstanceOf(DesktopThemeSyncError);
    expect(error).toMatchObject({ theme: "dark", cause });

    setTheme.mockClear();
    syncDesktopTheme(snapshotOf("dark", "dark"));
    await Promise.resolve();
    await Promise.resolve();
    syncDesktopTheme(snapshotOf("dark", "dark"));
    await Promise.resolve();
    await Promise.resolve();

    expect(setTheme).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledWith(
      "Failed to sync the dark theme to the desktop shell.",
      expect.objectContaining({
        theme: "dark",
        errorTag: "DesktopThemeSyncError",
      }),
    );
    for (const [, attributes] of errorLog.mock.calls) {
      expect(attributes).not.toHaveProperty("cause");
      expect(JSON.stringify(attributes)).not.toContain(cause.message);
    }
  });
});

describe("native glass theme", () => {
  it("persists the glass style and resyncs it without changing the theme", async () => {
    const storage = createStorage();
    storage.setItem("t3code:theme", "liquid-glass");
    const setTheme = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", {
      localStorage: storage,
      desktopBridge: { setTheme, supportsVibrancy: true, supportsLiquidGlass: true },
    });
    vi.doMock("react", async (importOriginal) => ({
      ...(await importOriginal<typeof import("react")>()),
      useCallback: <A>(callback: A) => callback,
      useEffect: () => undefined,
      useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
    }));
    const { getThemeSnapshot, useTheme, syncDesktopTheme } = await import("./useTheme");
    expect(useTheme().glassStyle).toBe("regular");
    syncDesktopTheme(getThemeSnapshot());
    expect(setTheme).toHaveBeenLastCalledWith("light", { vibrancy: true, glassStyle: "regular" });
    expect(useTheme().setGlassStyle("clear")).toBe(true);
    expect(useTheme().glassStyle).toBe("clear");
    syncDesktopTheme(getThemeSnapshot());
    expect(setTheme).toHaveBeenLastCalledWith("light", { vibrancy: true, glassStyle: "clear" });
    syncDesktopTheme(getThemeSnapshot());
    expect(setTheme).toHaveBeenCalledTimes(2);
    expect(storage.getItem("t3code:theme")).toBe("liquid-glass");
    expect(storage.getItem("t3code:liquid-glass-style")).toBe("clear");
    useTheme().setGlassStyle("regular");
    syncDesktopTheme(getThemeSnapshot());
    expect(setTheme).toHaveBeenLastCalledWith("light", { vibrancy: true, glassStyle: "regular" });
  });

  it("uses the selected appearance half and clears glass when returning to an opaque theme", async () => {
    const setTheme = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", {
      desktopBridge: { setTheme, supportsVibrancy: true },
      localStorage: createStorage(),
    });
    const { syncDesktopThemePreference, syncDesktopTheme } = await import("./useTheme");
    await syncDesktopThemePreference(
      { setTheme, supportsVibrancy: true },
      "system",
      false,
      "light",
      { light: "liquid-glass", dark: "cloud" },
    );
    expect(setTheme).toHaveBeenLastCalledWith("light", { vibrancy: true });
    await syncDesktopThemePreference(
      { setTheme, supportsVibrancy: true },
      "system",
      false,
      "dark",
      { light: "liquid-glass", dark: "cloud" },
    );
    expect(setTheme).toHaveBeenLastCalledWith("dark", { vibrancy: false });
    syncDesktopTheme(snapshotOf("liquid-glass"));
    expect(setTheme).toHaveBeenLastCalledWith("light", { vibrancy: true });
    syncDesktopTheme(snapshotOf("cloud"));
    expect(setTheme).toHaveBeenLastCalledWith("light", { vibrancy: false });
  });

  it("keeps theme switching compatible with older desktop shells", async () => {
    const setTheme = vi.fn().mockResolvedValue(undefined);
    const { syncDesktopThemePreference } = await import("./useTheme");
    await syncDesktopThemePreference({ setTheme }, "liquid-glass", false, "light", null);
    expect(setTheme).toHaveBeenCalledExactlyOnceWith("light");
  });
});
