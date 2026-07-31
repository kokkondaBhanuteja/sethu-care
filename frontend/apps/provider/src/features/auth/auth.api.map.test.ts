import { describe, expect, it } from "vitest";

import { toSession } from "./auth.api.map";

describe("toSession", () => {
  // huma runs with FieldsOptionalByDefault, so EVERY generated field is optional - including the
  // token and the role. A session built from a half-present response would fail later, somewhere
  // unrelated, as a mystery 401.
  it("returns null when the token is missing", () => {
    expect(toSession({ user: { id: "u1", role: "TECHNICIAN" } })).toBeNull();
  });

  it("returns null when the user id is missing", () => {
    expect(toSession({ token: "jwt", user: { role: "TECHNICIAN" } })).toBeNull();
  });

  // Defence in depth behind the backend's audience rule: it catches a correctly-provisioned
  // CUSTOMER opening the technician app, which is a support call rather than an attack.
  it("refuses a non-technician role", () => {
    expect(toSession({ token: "jwt", user: { id: "u1", role: "CUSTOMER" } })).toBeNull();
  });

  it("maps a complete technician response", () => {
    expect(
      toSession({ token: "jwt", user: { id: "u1", role: "TECHNICIAN", name: "Asha" } }),
    ).toEqual({
      token: "jwt",
      technicianId: "u1",
      name: "Asha",
    });
  });
});
