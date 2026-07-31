// The /auth/verify response carries no user id — only `token`, `role` and `name`
// (backend/internal/httpapi/auth.go's verifyResponse). The id lives inside the signed token itself:
// Signer.Issue writes it as the JWT's `sub` claim (backend/internal/auth/jwt.go). This reads that
// claim back out WITHOUT checking the token's signature.
//
// That is not a security shortcut. The backend has already authenticated this exact call by the time
// this runs — it is our own token, moments after /auth/verify minted it — and every later request is
// still verified server-side, per request, on the bearer token itself. This only gives the session
// store something to key off locally; it is never the basis for an authorization decision.

const BASE64URL_SEGMENT_LENGTH = 4;

/** The technician's user id (the JWT's `sub` claim), or null if the token cannot be read as one. */
export function subjectFromToken(token: string): string | null {
  const payloadSegment = token.split(".")[1];
  if (!payloadSegment) return null;

  try {
    const claims: unknown = JSON.parse(decodeBase64UrlSegment(payloadSegment));
    if (typeof claims !== "object" || claims === null) return null;
    const subject = (claims as { sub?: unknown }).sub;
    return typeof subject === "string" ? subject : null;
  } catch {
    return null;
  }
}

/**
 * Every claim this app reads (`sub`, `role`, timestamps) is ASCII, so a raw `atob` is enough — no
 * UTF-8 repair step, unlike a general-purpose JWT decoder.
 */
function decodeBase64UrlSegment(segment: string): string {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength =
    (BASE64URL_SEGMENT_LENGTH - (base64.length % BASE64URL_SEGMENT_LENGTH)) %
    BASE64URL_SEGMENT_LENGTH;
  return atob(base64 + "=".repeat(paddingLength));
}
