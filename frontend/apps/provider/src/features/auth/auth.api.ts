import { requestOtp, verifyOtp } from "@sethu/api-client";

import { subjectFromToken } from "./auth.jwt";
import { toSession } from "./auth.api.map";
import { toE164 } from "./auth.phone";
import type { TechnicianSession } from "./auth.types";

// THE ONLY DATA BOUNDARY for auth. Both operations are unauthenticated — they are how a session
// comes into existence.

export interface OtpRequestResult {
  /**
   * The code, echoed by the server ONLY when SETHU_DEV_OTP=true. Undefined in every real deployment.
   * It exists so a local run needs no SMS provider; the screen shows it only in a dev build.
   */
  devCode: string | undefined;
}

/** Ask for a login code. `phone` is whatever the technician typed; normalisation happens here. */
export async function sendLoginCode(phone: string): Promise<OtpRequestResult> {
  const response = await requestOtp({ body: { phone: toE164(phone) }, throwOnError: true });
  return { devCode: response.data?.dev_code };
}

/**
 * Exchange the code for a technician session, or null when the response cannot support one.
 *
 * AUDIENCE TECHNICIAN: find-only on the backend (Task 1). An unknown phone is refused and no
 * account is created, so a technician who mistypes a digit gets a clean refusal rather than a junk
 * customer account and an empty app.
 */
export async function verifyLoginCode(
  phone: string,
  code: string,
): Promise<TechnicianSession | null> {
  const response = await verifyOtp({
    body: { phone: toE164(phone), code, audience: "technician" },
    throwOnError: true,
  });
  const body = response.data;
  if (!body?.token) return null;

  return toSession({
    token: body.token,
    user: {
      // The response itself carries no id (see auth.jwt.ts) — it is read off the token this same
      // response just issued.
      id: subjectFromToken(body.token) ?? undefined,
      role: body.role,
      name: body.name,
    },
  });
}
