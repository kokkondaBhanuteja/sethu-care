// @vitest-environment jsdom
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Link, Route, Routes } from "react-router";

import { AuthenticatedLayout } from "./AuthenticatedLayout";

// This suite's global vitest config runs with `globals: false` and no jsdom setup file (the rest of
// this app's tests are pure Node), so testing-library's automatic afterEach cleanup never registers
// itself on its own — see src/routes/RequirePushPermission.test.tsx for the same note.
afterEach(() => {
  cleanup();
});

const mockUseAvailability = vi.fn();
vi.mock("../features/availability/useAvailability", () => ({
  useAvailability: () => mockUseAvailability(),
}));

// A spy that also behaves like the real hook enough to prove mount/unmount timing: it registers a
// useEffect whose cleanup only runs when the COMPONENT CALLING IT unmounts, not when its `online`
// argument merely changes value across a re-render.
const onlineLocationMounts: boolean[] = [];
const onlineLocationUnmounts: boolean[] = [];
vi.mock("../features/availability/useOnlineLocation", () => ({
  useOnlineLocation: (online: boolean) => {
    useEffect(() => {
      onlineLocationMounts.push(online);
      return () => {
        onlineLocationUnmounts.push(online);
      };
    }, []);
  },
}));

/**
 * THE BUG THIS PROVES FIXED: `useOnlineLocation` used to live inside `TodayPage` (formerly
 * `TodayScreen`) alone — the route element for `/`. Navigating to the job or account screen
 * unmounted it while the technician was still ONLINE, silently starving dispatch of exactly the
 * idle-online population it ranks on. A test that only asserts `shouldTrackLocation`'s pure boolean
 * (see useOnlineLocation.test.ts) cannot catch this — the boolean was always computed correctly; the
 * bug was which COMPONENT held the effect that acted on it.
 *
 * This renders the REAL `AuthenticatedLayout` as a react-router layout route's parent element, with
 * two real child routes nested under it, and navigates between them via a real `<Link>` — proving
 * the hook's mount survives the navigation rather than merely asserting on `AuthenticatedLayout` in
 * isolation. If `useOnlineLocation` were reintroduced inside one child page instead of this shared
 * parent (the exact regression), the mock's cleanup would fire on navigation and this test would fail.
 */
describe("AuthenticatedLayout", () => {
  it("keeps the location watch mounted across navigation between its child routes", () => {
    mockUseAvailability.mockReturnValue({ online: true });
    onlineLocationMounts.length = 0;
    onlineLocationUnmounts.length = 0;

    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<AuthenticatedLayout />}>
            <Route
              path="/"
              element={
                <div>
                  today screen
                  <Link to="/account">go to account</Link>
                </div>
              }
            />
            <Route path="/account" element={<div>account screen</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("today screen")).toBeTruthy();
    expect(onlineLocationMounts).toEqual([true]);
    expect(onlineLocationUnmounts).toEqual([]);

    fireEvent.click(screen.getByText("go to account"));

    // The child route changed — this is the navigation that used to kill the watch.
    expect(screen.queryByText("today screen")).toBeNull();
    expect(screen.getByText("account screen")).toBeTruthy();

    // But the PARENT (AuthenticatedLayout) never unmounted, so neither did the hook it calls: still
    // exactly one mount, still zero unmounts. This is the assertion that fails if the watch is ever
    // moved back into a child page.
    expect(onlineLocationMounts).toEqual([true]);
    expect(onlineLocationUnmounts).toEqual([]);
  });
});
