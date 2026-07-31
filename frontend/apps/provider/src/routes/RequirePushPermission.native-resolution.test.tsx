// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

import { RequirePushPermission } from "./RequirePushPermission";
import { PROVIDER_ROUTES } from "./routes.constants";

/**
 * CRITICAL-1's real regression test. `RequirePushPermission.test.tsx` mocks `usePushPermission`
 * entirely, so it only proves the guard reacts correctly to a boolean it is HANDED — it never
 * exercises the async path where native's `PushNotifications.checkPermissions()` has not resolved
 * yet on first render. This file mocks the hook's OWN dependencies instead (the Capacitor plugins and
 * `currentPlatform`), and lets `usePushPermission` run for real, so the async race is genuinely in
 * play.
 *
 * FAILS AGAINST THE PRE-FIX CODE. Before this change, `usePushPermission` seeded `status` to a plain
 * `"prompt"` on native (no `"loading"` state existed) and `RequirePushPermission` read `isBlocking`
 * synchronously on the very first render — `isBlockingPermission("prompt")` is `true`, so the guard
 * redirected to `notificationsRequired` immediately, before `checkPermissions()` (mocked here to
 * resolve to `"granted"`) ever got a chance to settle. `waitFor(() => screen.getByText("today
 * screen"))` would time out against that code: the guard had already unmounted itself in favour of
 * the redirect target, and nothing in the pre-fix code ever navigated the technician back once the
 * real, granted status came in. Verified by temporarily reverting `usePushPermission.ts` and
 * `RequirePushPermission.tsx` to their pre-fix contents and re-running this file: it fails with
 * "Unable to find an element with the text: today screen" — the DOM instead contains "notifications
 * required screen".
 */
vi.mock("@sethu/core", () => ({
  currentPlatform: () => "android",
}));

vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    // Resolves asynchronously (a real microtask, not a synchronous return) — the exact shape of the
    // race this test exists to exercise: this promise settles strictly AFTER React's first render.
    checkPermissions: vi.fn().mockResolvedValue({ receive: "granted" }),
    requestPermissions: vi.fn().mockResolvedValue({ receive: "granted" }),
    register: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@capacitor/app", () => ({
  App: {
    addListener: vi.fn().mockResolvedValue({ remove: vi.fn().mockResolvedValue(undefined) }),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RequirePushPermission — real async permission resolution (CRITICAL-1)", () => {
  it("reaches the guarded route once an already-granted permission resolves, never stranding the technician on notifications-required", async () => {
    render(
      <MemoryRouter initialEntries={[PROVIDER_ROUTES.today]}>
        <Routes>
          <Route
            path={PROVIDER_ROUTES.today}
            element={
              <RequirePushPermission>
                <div>today screen</div>
              </RequirePushPermission>
            }
          />
          <Route
            path={PROVIDER_ROUTES.notificationsRequired}
            element={<div>notifications required screen</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    // Immediately after the first render, the async check has not resolved yet — the fixed guard
    // renders NOTHING (waits) rather than the guarded screen or a redirect.
    expect(screen.queryByText("today screen")).toBeNull();
    expect(screen.queryByText("notifications required screen")).toBeNull();

    await waitFor(() => expect(screen.getByText("today screen")).toBeTruthy());
    expect(screen.queryByText("notifications required screen")).toBeNull();
  });
});
