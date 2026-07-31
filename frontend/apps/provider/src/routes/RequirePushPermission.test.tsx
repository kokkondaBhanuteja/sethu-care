// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

import { RequirePushPermission } from "./RequirePushPermission";
import { PROVIDER_ROUTES } from "./routes.constants";

const mockUsePushPermission = vi.fn();
vi.mock("../features/push/usePushPermission", () => ({
  usePushPermission: () => mockUsePushPermission(),
}));

// This suite's global vitest config runs with `globals: false` and no jsdom setup file (the rest of
// this app's tests are pure Node), so testing-library's automatic afterEach cleanup — normally wired
// via a global `afterEach` — never registers itself. Without this, the SECOND test in this file
// would assert against BOTH renders' DOM at once.
afterEach(() => {
  cleanup();
});

/**
 * This is the test the brief flagged as the one that actually matters: `isBlockingPermission`
 * (in usePushPermission.test.ts) proves the BOOLEAN is computed correctly, but says nothing about
 * whether a blocking boolean actually stops a technician from reaching the screen it is supposed to
 * gate. This renders the REAL guard inside a REAL react-router tree and asserts on where the
 * technician actually lands — it fails if the redirect target, the condition, or the route wiring
 * regresses, not just if the pure function does.
 */
function renderGuardedRoute(isBlocking: boolean) {
  mockUsePushPermission.mockReturnValue({ isBlocking });

  return render(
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
}

describe("RequirePushPermission", () => {
  it("renders the guarded screen when the permission is not blocking", () => {
    renderGuardedRoute(false);

    expect(screen.getByText("today screen")).toBeTruthy();
    expect(screen.queryByText("notifications required screen")).toBeNull();
  });

  // The failure this guards against: a technician with no notification permission opening today's
  // jobs and never finding out push is what they are missing. If the redirect were removed, or
  // pointed at the wrong route, or gated on the wrong condition, this is the test that would catch
  // it — "today screen" would render instead.
  it("redirects to the notifications-required screen when the permission is blocking", () => {
    renderGuardedRoute(true);

    expect(screen.queryByText("today screen")).toBeNull();
    expect(screen.getByText("notifications required screen")).toBeTruthy();
  });
});
