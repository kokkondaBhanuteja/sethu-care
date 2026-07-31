import { afterEach, describe, expect, it, vi } from "vitest";

// vi.hoisted: vi.mock's factories below run before this file's own top-level code, so anything
// they reference (the call-order log, the mock functions themselves) has to be created through
// this — mirrors apps/admin/src/features/map/MapSurface.test.tsx's own module-boundary double.
const doubles = vi.hoisted(() => ({
  calls: [] as string[],
  deviceToken: "device-token-abc" as string | null,
  unregisterShouldReject: false,
}));

vi.mock("../features/push/push.api", () => ({
  getLastKnownDeviceToken: vi.fn(() => doubles.deviceToken),
  unregisterDeviceToken: vi.fn(async () => {
    doubles.calls.push("unregisterDeviceToken");
    if (doubles.unregisterShouldReject) throw new Error("network error");
  }),
}));

vi.mock("../features/auth/session.store", () => ({
  useSession: {
    getState: () => ({
      signOut: vi.fn(async () => {
        doubles.calls.push("sessionSignOut");
      }),
    }),
  },
}));

import { unregisterDeviceToken } from "../features/push/push.api";
import { signOutAndUnregisterDevice } from "./signOut";

afterEach(() => {
  doubles.calls = [];
  doubles.deviceToken = "device-token-abc";
  doubles.unregisterShouldReject = false;
  vi.clearAllMocks();
});

describe("signOutAndUnregisterDevice", () => {
  // THE test the review asked for: not "were both called" (which passes even with the order
  // reversed — the exact bug this is meant to catch) but that the device unregister happens WHILE
  // the session is still intact, i.e. strictly before the session is cleared. DELETE
  // /me/devices/{token} is scoped to /me/ and needs a still-valid session token to authorize the
  // call at all — reversing this order is exactly the kind of change a later refactor could make
  // without the app visibly breaking, and the consequence is the next technician holding this
  // handset receiving the previous one's job notifications.
  it("unregisters the device token BEFORE clearing the session, not after", async () => {
    await signOutAndUnregisterDevice();

    expect(doubles.calls).toEqual(["unregisterDeviceToken", "sessionSignOut"]);
  });

  it("still clears the session when there is no device token to unregister", async () => {
    doubles.deviceToken = null;

    await signOutAndUnregisterDevice();

    expect(unregisterDeviceToken).not.toHaveBeenCalled();
    expect(doubles.calls).toEqual(["sessionSignOut"]);
  });

  // Best-effort: a failed unregister (offline, already revoked) must never leave a technician
  // stuck signed in — that would be worse than a stale device row the server can still
  // garbage-collect.
  it("still clears the session when the unregister call fails", async () => {
    doubles.unregisterShouldReject = true;

    await signOutAndUnregisterDevice();

    expect(doubles.calls).toEqual(["unregisterDeviceToken", "sessionSignOut"]);
  });
});
