// Shapes owned by this feature. Server DTOs come from @sethu/api-client; these are the two things
// the wire shape does NOT give us directly, so they are declared here rather than retyped by hand
// from the generated types.

/**
 * What `toSession` accepts: the flat `/auth/verify` response (`token`, `role`, `name` — no id) plus
 * the id that `auth.api.ts` recovers separately, by reading the `sub` claim off the freshly-issued
 * token (see `auth.jwt.ts`). Nested under `user` because that is the shape a session actually is —
 * an identity plus a credential — even though the wire response is flatter than that.
 *
 * Every field is optional: huma runs with FieldsOptionalByDefault, so nothing the backend sends is
 * guaranteed present on the wire, including the token itself.
 */
export interface VerifyOtpResult {
  token?: string;
  user?: {
    id?: string;
    role?: string;
    name?: string;
  };
}

/** A session `toSession` was willing to build — meaning token, technicianId and the TECHNICIAN role
 *  were all present. Nothing downstream needs to re-check any of that. */
export interface TechnicianSession {
  token: string;
  technicianId: string;
  name?: string;
}
