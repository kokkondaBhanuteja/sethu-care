import { describe, expect, it } from "vitest";

import { isValidJobToken } from "./jobToken";

describe("isValidJobToken", () => {
  it("accepts a well-formed job-link token", () => {
    expect(isValidJobToken("jt_abc123")).toBe(true);
  });

  it("rejects a token missing the jt_ prefix", () => {
    expect(isValidJobToken("abc123")).toBe(false);
  });

  it("rejects a bare prefix with nothing after it", () => {
    expect(isValidJobToken("jt_")).toBe(false);
  });

  it("rejects null, undefined and non-string values", () => {
    expect(isValidJobToken(null)).toBe(false);
    expect(isValidJobToken(undefined)).toBe(false);
  });
});
