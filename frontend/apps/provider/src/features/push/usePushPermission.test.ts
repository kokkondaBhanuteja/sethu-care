import { describe, expect, it } from "vitest";

import { isBlockingPermission } from "./usePushPermission";

describe("isBlockingPermission", () => {
  // Push is the ONLY routine channel by which work arrives. A technician who declined the prompt
  // is invisible with no symptom - they sit online all day and wonder why the phone is quiet. So
  // the app blocks rather than degrading.
  it("blocks when permission is denied", () => {
    expect(isBlockingPermission("denied")).toBe(true);
  });

  it("blocks when permission has never been asked for", () => {
    expect(isBlockingPermission("prompt")).toBe(true);
  });

  it("does not block when granted", () => {
    expect(isBlockingPermission("granted")).toBe(false);
  });
});
