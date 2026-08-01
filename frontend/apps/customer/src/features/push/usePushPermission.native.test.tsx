// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

import { usePushPermission } from "./usePushPermission";

vi.mock("@sethu/core", () => ({
  currentPlatform: () => "android",
}));

const checkPermissions = vi.fn();
const requestPermissions = vi.fn();
const register = vi.fn().mockResolvedValue(undefined);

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

describe("usePushPermission on native", () => {
  // Mirrors apps/provider's IMPORTANT-2 regression test: registration must happen on every mount
  // that resolves to "granted", not only inside request()'s own grant transition — otherwise a
  // customer who already granted OS permission on a previous launch never gets a fresh token
  // registered (and, at sign-out, push.api.ts's lastKnownDeviceToken is never repopulated, so the
  // stale-handset problem this whole slice cares about goes unfixed). FAILS if `refresh()`'s
  // `if (nextStatus === "granted") await PushNotifications.register()` line is removed.
  it("registers on a mount that resolves to granted, not only inside request()", async () => {
    checkPermissions.mockResolvedValue({ receive: "granted" });

    const { result } = renderHook(() => usePushPermission());

    await waitFor(() => expect(result.current.status).toBe("granted"));
    expect(register).toHaveBeenCalled();
  });

  it("reports denied without registering", async () => {
    checkPermissions.mockResolvedValue({ receive: "denied" });

    const { result } = renderHook(() => usePushPermission());

    await waitFor(() => expect(result.current.status).toBe("denied"));
    expect(register).not.toHaveBeenCalled();
  });

  // A REJECTED checkPermissions() (an unconfigured push plugin) must fall back to "prompt", never
  // hang at "loading" forever — this is the state that lets PushOptInPrompt actually show the nudge
  // and give the customer a way to try, rather than silently showing nothing forever.
  it("falls back to prompt when checkPermissions rejects", async () => {
    checkPermissions.mockRejectedValue(new Error("plugin not configured"));

    const { result } = renderHook(() => usePushPermission());

    await waitFor(() => expect(result.current.status).toBe("prompt"));
  });

  // Nothing left to ask for once denied — mirrors apps/provider's same guard. Not the primary
  // safety net (PushOptInPrompt already stops rendering the banner once denied), but request()
  // must not itself re-trigger a native call that can only ever no-op.
  it("does not call requestPermissions once already denied", async () => {
    checkPermissions.mockResolvedValue({ receive: "denied" });

    const { result } = renderHook(() => usePushPermission());
    await waitFor(() => expect(result.current.status).toBe("denied"));

    await result.current.request();

    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it("requests permission and registers on a fresh grant", async () => {
    checkPermissions.mockResolvedValue({ receive: "prompt" });
    requestPermissions.mockResolvedValue({ receive: "granted" });

    const { result } = renderHook(() => usePushPermission());
    await waitFor(() => expect(result.current.status).toBe("prompt"));

    await result.current.request();

    expect(requestPermissions).toHaveBeenCalled();
    await waitFor(() => expect(result.current.status).toBe("granted"));
    expect(register).toHaveBeenCalled();
  });
});
