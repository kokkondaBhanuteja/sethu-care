import { describe, expect, it } from "vitest";

import { subjectFromToken } from "./auth.jwt";

const SAMPLE_TECHNICIAN_ID = "11111111-1111-1111-1111-111111111111";

/** Builds a token shaped like the backend's (header.payload.signature) without signing it — this
 *  utility never checks the signature, so a test token needs none either. */
function tokenWithPayload(payload: Record<string, unknown>): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  return `${header}.${body}.unsigned`;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

describe("subjectFromToken", () => {
  it("reads the sub claim out of a well-formed token", () => {
    const token = tokenWithPayload({ sub: SAMPLE_TECHNICIAN_ID, role: "TECHNICIAN" });
    expect(subjectFromToken(token)).toBe(SAMPLE_TECHNICIAN_ID);
  });

  it("returns null for a string with no payload segment", () => {
    expect(subjectFromToken("not-a-jwt")).toBeNull();
  });

  it("returns null when the payload segment is not valid base64url JSON", () => {
    expect(subjectFromToken("header.not-valid-json.signature")).toBeNull();
  });

  it("returns null when sub is missing or is not a string", () => {
    expect(subjectFromToken(tokenWithPayload({ role: "TECHNICIAN" }))).toBeNull();
    expect(subjectFromToken(tokenWithPayload({ sub: 42 }))).toBeNull();
  });
});
