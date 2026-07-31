import type { TechnicianSession, VerifyOtpResult } from "./auth.types";

/** The only role this app is allowed to sign a session in as. */
const TECHNICIAN_ROLE = "TECHNICIAN";

/**
 * Build a session from a verify response, or refuse to.
 *
 * huma runs with FieldsOptionalByDefault, so EVERY generated field is optional — including the
 * token and the role. A session built from a half-present response would fail later, somewhere
 * unrelated, as a mystery 401, so this is the one place that checks all three requirements before
 * a session is allowed to exist: a token, a technician id, and the TECHNICIAN role.
 *
 * The role check is defence in depth behind the backend's audience rule (Task 1's find-only gate
 * on `audience: "technician"`): it catches a correctly-provisioned CUSTOMER opening the technician
 * app, which is a support call rather than an attack.
 */
export function toSession(raw: VerifyOtpResult): TechnicianSession | null {
  const token = raw.token;
  const technicianId = raw.user?.id;
  if (!token || !technicianId) return null;
  if (raw.user?.role !== TECHNICIAN_ROLE) return null;

  const name = raw.user?.name;
  return name !== undefined ? { token, technicianId, name } : { token, technicianId };
}
