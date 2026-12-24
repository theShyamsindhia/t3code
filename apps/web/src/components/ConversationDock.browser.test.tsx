import "../index.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily; importing it here keeps its first transform out of the timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  dispatchedCommands,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { render } from "../../test/render";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

// regression: #57058 clicking the open thread's dock chat again left focus on the row
it("clicking the open thread's dock chat again keeps the composer ready to type", async () => {
  await page.viewport(1400, 900);
  const alpha = threadWithHistory("refocus-alpha", 1);
  const beta = threadWithHistory("refocus-beta", 1);
  using _environment = installFakeEnvironment([alpha, beta]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${alpha.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const betaKey = scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, beta.id));
  const betaRow = page.elementLocator(
    await vi.waitFor(() => {
      const row = document.querySelector<HTMLElement>(
        `[role="button"][data-conversation-dock-row="${betaKey}"]`,
      );
      expect(row).not.toBeNull();
      return row!;
    }),
  );
  await expect.element(betaRow).toBeVisible();

  await userEvent.click(betaRow);
  await vi.waitFor(() => expect(router.state.location.pathname).toContain(beta.id));
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveFocus();

  await userEvent.click(betaRow);
  await expect.element(editor).toHaveFocus();
});

it("F2 right after clicking the open thread's dock chat still starts its rename", async () => {
  await page.viewport(1400, 900);
  const alpha = threadWithHistory("rename-alpha", 1);
  const beta = threadWithHistory("rename-beta", 1);
  using _environment = installFakeEnvironment([alpha, beta]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${beta.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const betaKey = scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, beta.id));
  const betaRow = page.elementLocator(
    await vi.waitFor(() => {
      const row = document.querySelector<HTMLElement>(
        `[role="button"][data-conversation-dock-row="${betaKey}"]`,
      );
      expect(row).not.toBeNull();
      return row!;
    }),
  );
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveFocus();

  await userEvent.click(betaRow);
  await expect.element(editor).toHaveFocus();
  const focusedKeys: string[] = [];
  const recordKey = (event: Event) => {
    if (event instanceof KeyboardEvent) focusedKeys.push(event.key);
  };
  editor.element().addEventListener("keydown", recordKey);
  await userEvent.keyboard("{F2}");
  editor.element().removeEventListener("keydown", recordKey);
  await vi.waitFor(() =>
    expect(document.querySelector(`[data-thread-item="${betaKey}"] input`)).toHaveFocus(),
  );
  // The focused surface (a terminal, when one has focus) must not also receive the F2.
  expect(focusedKeys).toEqual([]);
});

it("a confirmed dock rename shows the new title while the server is saving it", async () => {
  await page.viewport(1400, 900);
  const thread = threadWithHistory("rename-pending", 1);
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    holdCommand: (command) => command.type === "thread.metadata.update",
  });
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  const threadKey = scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, thread.id));
  const row = await vi.waitFor(() => {
    const element = document.querySelector<HTMLElement>(
      `[role="button"][data-conversation-dock-row="${threadKey}"]`,
    );
    expect(element).not.toBeNull();
    return element!;
  });
  await userEvent.click(page.elementLocator(row));
  await userEvent.keyboard("{F2}");
  const input = await vi.waitFor(() => {
    const element = document.querySelector<HTMLInputElement>(
      `[data-thread-item="${threadKey}"] input`,
    );
    expect(element).toHaveFocus();
    return element!;
  });
  await userEvent.fill(page.elementLocator(input), "Deployment tasks");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(dispatchedCommands().map((command) => command.type)).toContain("thread.metadata.update"),
  );

  await vi.waitFor(() =>
    expect(document.querySelector(`[data-thread-item="${threadKey}"] input`)).toBeNull(),
  );
  expect(document.querySelector(`[data-thread-item="${threadKey}"]`)?.textContent).toContain(
    "Deployment tasks",
  );
  expect(document.querySelector(`[data-thread-item="${threadKey}"]`)?.textContent).not.toContain(
    thread.title,
  );
});

it("keeps the warmest chat in the middle of the strip and the open one in sight", async () => {
  await page.viewport(1400, 900);
  const threads = Array.from({ length: 16 }, (_, index) => ({
    ...threadWithHistory(`warmth-${index}`, 1),
    shell: {
      latestRunId: null,
      latestUserMessageAt: DateTime.makeUnsafe(Date.UTC(2026, 5, 20) - index * 3_600_000),
      // Pins used to fill the strip's start whatever their age.
      ...(index > 10 ? { pinnedAt: DateTime.makeUnsafe(0), pinOrderKey: `a${index}` } : {}),
    },
  }));
  using _environment = installFakeEnvironment(threads, {
    // Only the desktop app binds the thread jumps; the browser keeps those keys for its tabs.
    keybindings: DEFAULT_RESOLVED_KEYBINDINGS.map(({ whenAst, ...binding }) =>
      binding.command.startsWith("thread.jump.") || whenAst === undefined
        ? binding
        : { ...binding, whenAst },
    ),
  });
  const coldest = threads.at(-1)!;
  await using app = await openApp(`/${ENVIRONMENT_ID}/${coldest.id}`);
  const pill = (index: number) =>
    document
      .querySelector(
        `[data-conversation-dock-row="${scopedThreadKey(scopeThreadRef(ENVIRONMENT_ID, threads[index]!.id))}"]`,
      )!
      .getBoundingClientRect();
  const strip = () =>
    document.querySelector("[data-conversation-dock-scroll]")!.getBoundingClientRect();
  const fromMiddle = (index: number) =>
    Math.abs(pill(index).left + pill(index).width / 2 - (strip().left + strip().width / 2));

  await vi.waitFor(() => expect(fromMiddle(0)).toBeLessThan(2));
  expect(fromMiddle(1)).toBeLessThan(fromMiddle(3));
  expect(fromMiddle(3)).toBeLessThan(fromMiddle(9));
  expect(pill(15).left).toBeGreaterThanOrEqual(strip().left);
  expect(pill(15).right).toBeLessThanOrEqual(strip().right);

  await userEvent.keyboard("{ControlOrMeta>}2{/ControlOrMeta}");
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${threads[1]!.id}`),
  );
});

it("Escape clears the dock's search, then closes it, and the search is offered again", async () => {
  await page.viewport(1400, 900);
  const threads = [threadWithHistory("alpha", 1), threadWithHistory("beta", 1)];
  using _environment = installFakeEnvironment(threads);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${threads[0]!.id}`);
  const open = page.getByRole("button", { name: "Search chats" });
  await userEvent.click(open);
  const field = page.getByRole("combobox", { name: "Search threads" });
  await userEvent.fill(field, "beta");
  await expect.element(page.getByRole("listbox", { name: "Thread search results" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(field).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  await expect.element(field).not.toBeInTheDocument();
  await userEvent.click(open);
  await expect.element(page.getByRole("option", { name: "beta" })).toBeVisible();
});
