// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

import { usePushPermission } from "./usePushPermission";

/**
 * WEB HAS NO PUSH AT ALL — this pins that "unavailable" is not just the initial value but a
 * permanent one, and that `request()` never reaches for a browser API that could mislead a customer
 * into thinking something was configured that was not (see the file's own top comment for why this
 * differs from apps/provider's web behaviour, which DOES read the real browser permission).
 *
 * FAILS AGAINST A NAIVE PORT of apps/provider's hook: that version calls
 * `Notification.requestPermission()` on web and reports the real `Notification.permission`, which
 * would make this test's `requestPermissions`/`checkPermissions` mocks moot but would also make
 * `status` become "granted"/"denied"/"prompt" on web — exactly the "offering something that can
 * never be delivered" failure this hook exists to avoid. If `usePushPermission` were reverted to
 * that shape, `status` here would not stay "unavailable".
 */
vi.mock("@sethu/core", () => ({
  currentPlatform: () => "web",
}));

const checkPermissions = vi.fn();
const requestPermissions = vi.fn();
const register = vi.fn();

vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    checkPermissions: (...args: unknown[]) => checkPermissions(...args),
    requestPermissions: (...args: unknown[]) => requestPermissions(...args),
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

describe("usePushPermission on web", () => {
  it("reports unavailable and never calls a native permission API", async () => {
    const { result } = renderHook(() => usePushPermission());

    expect(result.current.status).toBe("unavailable");

    await result.current.request();

    expect(checkPermissions).not.toHaveBeenCalled();
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    // Still unavailable — request() must not have flipped it to anything else.
    await waitFor(() => expect(result.current.status).toBe("unavailable"));
  });
});
