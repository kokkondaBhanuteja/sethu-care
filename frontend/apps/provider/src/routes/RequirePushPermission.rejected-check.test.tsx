// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

import { RequirePushPermission } from "./RequirePushPermission";
import { PROVIDER_ROUTES } from "./routes.constants";

/**
 * LATENT FIX (found in re-review of CRITICAL-1's own fix): `PushNotifications.checkPermissions()`
 * can REJECT, not only resolve — the push plugin is present but unconfigured (no
 * GoogleService-Info.plist/google-services.json supplied yet, which is this app's actual current
 * state) is exactly the shape that throws. Before this fix, nothing caught that rejection, so
 * `status` stayed `"loading"` forever and `RequirePushPermission` (which waits on `"loading"` by
 * design, see the CRITICAL-1 test alongside this one) rendered nothing indefinitely — a permanent
 * blank screen with no affordance, WORSE than the bug CRITICAL-1 fixed: pre-fix, a stuck check at
 * least landed on the push-required screen, which has a button.
 *
 * Same technique as `RequirePushPermission.native-resolution.test.tsx`: mocks the hook's
 * dependencies, not the hook itself, so the real rejection path runs.
 *
 * FAILS AGAINST THE PRE-FIX CODE. Before the try/catch was added to `usePushPermission.ts`'s
 * `refresh()`, a rejected `checkPermissions()` left `status` at `"loading"` forever — this test's
 * `waitFor` would time out waiting for "notifications required screen", and the assertion that
 * "today screen" never renders would trivially "pass" for the wrong reason (nothing ever rendered
 * at all). Verified by temporarily reverting the try/catch and re-running: the test times out.
 */
vi.mock("@sethu/core", () => ({
  currentPlatform: () => "android",
}));

vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    checkPermissions: vi.fn().mockRejectedValue(new Error("push plugin not configured")),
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

describe("RequirePushPermission — a rejected checkPermissions() falls back to prompt, not a hang", () => {
  it("redirects to notifications-required rather than rendering nothing forever", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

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

    await waitFor(() => expect(screen.getByText("notifications required screen")).toBeTruthy());
    expect(screen.queryByText("today screen")).toBeNull();

    consoleError.mockRestore();
  });
});
