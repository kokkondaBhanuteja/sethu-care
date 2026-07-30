import { requestOtp, verifyOtp } from "@sethu/api-client";
import type { SessionUser } from "@sethu/core";

import { toE164 } from "./auth.phone";

// THE ONLY DATA BOUNDARY for auth. Both operations are unauthenticated — they are how a session comes
// into existence.

export interface OtpRequestResult {
  /**
   * The code, echoed by the server ONLY when SETHU_DEV_OTP=true. Undefined in every real deployment.
   * It exists so a local run needs no SMS provider; the screen shows it only in a dev build.
   */
  devCode: string | undefined;
}

/** Ask for a login code. `phone` is whatever the customer typed; normalisation happens here. */
export async function sendLoginCode(phone: string): Promise<OtpRequestResult> {
  const response = await requestOtp({ body: { phone: toE164(phone) }, throwOnError: true });
  return { devCode: response.data?.dev_code };
}

export interface VerifiedSession {
  token: string;
  user: SessionUser;
}

/**
 * Exchange the code for a session.
 *
 * Returns null when the response is missing a token — a 200 that cannot establish a session is a
 * contract violation, and treating it as success would leave the app "signed in" with nothing to
 * authenticate with, failing on the next request instead of this one.
 */
export async function verifyLoginCode(
  phone: string,
  code: string,
): Promise<VerifiedSession | null> {
  const response = await verifyOtp({
    body: { phone: toE164(phone), code },
    throwOnError: true,
  });
  const body = response.data;
  if (!body?.token) return null;

  return {
    token: body.token,
    user: {
      // The role comes from the server, never from the client. A customer app that assumed CUSTOMER
      // would hand a technician or an admin a customer session on their own phone.
      role: body.role === "TECHNICIAN" || body.role === "ADMIN" ? body.role : "CUSTOMER",
      name: body.name ?? "",
    },
  };
}
