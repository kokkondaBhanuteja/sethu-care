import { afterEach, describe, expect, it, vi } from "vitest";

// vi.hoisted: vi.mock's factories below run before this file's own top-level code, so anything they
// reference (the call-order log, the mock functions themselves) has to be created through this —
// mirrors apps/provider/src/lib/signOut.test.ts, which this test is a direct port of.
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

vi.mock("@sethu/core", () => ({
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
  // THE test this whole feature cares about: not "were both called" (which passes even with the
  // order reversed — the exact bug this exists to catch) but that the device unregister happens
  // WHILE the session is still intact, i.e. strictly before it is cleared. DELETE
  // /me/devices/{token} is scoped to /me/ and needs a still-valid session token to authorize the
  // call at all — reversing this order is exactly the kind of change a later refactor could make
  // without the app visibly breaking, and the consequence is the next person to use this handset
  // receiving the previous customer's booking notifications.
  //
  // FAILS AGAINST A REVERSED IMPLEMENTATION: swap the two lines in signOut.ts (session first, then
  // unregister) and this assertion breaks — clearing the session first means
  // useSession.getState().signOut() is a no-op mock either way here, but in the real app it would
  // invalidate the token the DELETE call needs, which is exactly the bug this test would no longer
  // be able to see if it only asserted "both were called".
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

  // Best-effort: a failed unregister (offline, already revoked) must never leave a customer stuck
  // signed in — that would be worse than a stale device row the server can still garbage-collect.
  it("still clears the session when the unregister call fails", async () => {
    doubles.unregisterShouldReject = true;

    await signOutAndUnregisterDevice();

    expect(doubles.calls).toEqual(["unregisterDeviceToken", "sessionSignOut"]);
  });
});
