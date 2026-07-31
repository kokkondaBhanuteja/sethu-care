import { describe, expect, it } from "vitest";

import { resolveAvailabilityAction } from "./AvailabilitySwitch";

describe("resolveAvailabilityAction", () => {
  // THE SWITCH MUST GENUINELY REFUSE TO GO ONLINE WITHOUT NOTIFICATION PERMISSION — not merely
  // report a status. This is the exact function AvailabilitySwitch's onClick calls, so a test that
  // reverts to "always toggle" (Task 8's failure mode: compiles, routes, but the real gate is gone)
  // fails here.
  //
  // Would this fail if reverted? Yes — a version that dropped the push-permission check would
  // return "toggle" instead.
  it("refuses to go online when push permission is blocking", () => {
    expect(
      resolveAvailabilityAction({ online: false, standing: "ACTIVE", isPushBlocked: true }),
    ).toBe("requireNotifications");
  });

  // A SUSPENDED technician is filtered out of dispatch regardless of what the switch says (see
  // dispatch.sql) — the switch refuses on their behalf rather than let it lie.
  //
  // Would this fail if reverted? Yes — a version that only checked push permission, ignoring
  // standing, would return "toggle" instead.
  it("refuses to go online when standing is SUSPENDED", () => {
    expect(
      resolveAvailabilityAction({ online: false, standing: "SUSPENDED", isPushBlocked: false }),
    ).toBe("blockedByStanding");
  });

  // Would this fail if reverted? Yes — same as above, for the other restricted standing.
  it("refuses to go online when standing is BLOCKED", () => {
    expect(
      resolveAvailabilityAction({ online: false, standing: "BLOCKED", isPushBlocked: false }),
    ).toBe("blockedByStanding");
  });

  // Would this fail if reverted? Yes — a version that also gated going OFFLINE on push permission
  // would return something other than "toggle" here, even though turning off is always safe.
  it("always allows going offline, even when push is blocked and standing is restricted", () => {
    expect(
      resolveAvailabilityAction({ online: true, standing: "BLOCKED", isPushBlocked: true }),
    ).toBe("toggle");
  });

  // The happy path: nothing blocks it.
  //
  // Would this fail if reverted? Yes — a version that always refused (e.g. a stray `return
  // "blockedByStanding"` at the top) would return anything but "toggle" here.
  it("allows going online when nothing blocks it", () => {
    expect(
      resolveAvailabilityAction({ online: false, standing: "ACTIVE", isPushBlocked: false }),
    ).toBe("toggle");
  });

  // Push permission is checked BEFORE standing — being unreachable is the more urgent problem to
  // name, and PROVIDER_ROUTES.notificationsRequired is the one place this app can actually send a
  // technician to fix something; there is no such destination for a restricted standing.
  //
  // Would this fail if reverted? Yes — a version that checked standing first would return
  // "blockedByStanding" instead.
  it("prefers requireNotifications when both push and standing block going online", () => {
    expect(
      resolveAvailabilityAction({ online: false, standing: "SUSPENDED", isPushBlocked: true }),
    ).toBe("requireNotifications");
  });
});
