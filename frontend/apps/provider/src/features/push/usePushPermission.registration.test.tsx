// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

import { usePushPermission } from "./usePushPermission";

/**
 * IMPORTANT-2's regression test: registration must happen on EVERY launch where permission is
 * already granted, not only inside `request()`'s own granted transition. `PushNotifications
 * .register()` is what actually gets a token and fires the `registration` event
 * `usePushNotificationListeners.ts` POSTs from — without a call here, a technician who already
 * granted OS permission (the common case on every relaunch after the first grant, and always the
 * case right after signing back in) never gets a fresh token registered with the backend.
 *
 * FAILS AGAINST THE PRE-FIX CODE. Before this change, `PushNotifications.register()` was called only
 * inside `request()`'s own `if (nextStatus === "granted")` branch — `usePushPermission`'s mount-time
 * `refresh()` (the path this test drives, mirroring a technician who launches the app with
 * permission already granted) called `checkPermissions()` and set `status`, and nothing else. This
 * test's `PushNotifications.register` mock would never be called, and `expect(...).toHaveBeenCalled()`
 * below fails. Verified by temporarily reverting `usePushPermission.ts`'s `refresh` to the pre-fix
 * version (no `register()` call after `checkPermissions()`) and re-running: `register` records zero
 * calls.
 */
vi.mock("@sethu/core", () => ({
  currentPlatform: () => "android",
}));

const checkPermissions = vi.fn().mockResolvedValue({ receive: "granted" });
const register = vi.fn().mockResolvedValue(undefined);

vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    checkPermissions: (...args: unknown[]) => checkPermissions(...args),
    requestPermissions: vi.fn().mockResolvedValue({ receive: "granted" }),
    register: (...args: unknown[]) => register(...args),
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

describe("usePushPermission — registration on every launch (IMPORTANT-2)", () => {
  it("calls PushNotifications.register() on a launch where permission was ALREADY granted, not only on a fresh grant", async () => {
    const { result } = renderHook(() => usePushPermission());

    await waitFor(() => expect(result.current.status).toBe("granted"));

    // No `request()` call happened above — this is purely the mount-time `checkPermissions()` path,
    // the shape of every relaunch after the first grant, including right after signing back in.
    expect(checkPermissions).toHaveBeenCalled();
    expect(register).toHaveBeenCalled();
  });
});
