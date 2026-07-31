// Shapes owned by this feature. Server DTOs come from @sethu/api-client; `VerifyOtpResult` is a
// convenience nesting of the flat `/auth/verify` response (`token`, `role`, `name`) so `toSession`
// reads like validating an identity rather than three independent optional strings.

/**
 * What `toSession` accepts — the `/auth/verify` response, `user` grouping the identity fields.
 *
 * Every field is optional: huma runs with FieldsOptionalByDefault, so nothing the backend sends is
 * guaranteed present on the wire, including the token itself.
 */
export interface VerifyOtpResult {
  token?: string;
  user?: {
    role?: string;
    name?: string;
  };
}

/** A session `toSession` was willing to build — meaning the token and the TECHNICIAN role were both
 *  present. Nothing downstream needs to re-check either. */
export interface TechnicianSession {
  token: string;
  name?: string;
}
