import { afterEach, describe, expect, it, vi } from "vitest";
import { client, configureApiClient } from "@sethu/api-client";

import { applyJobAction, fetchJob } from "./job.api";

const JOB_TOKEN = "jt_breakglass123";
const SESSION_TOKEN = "session-jwt-should-never-appear-here";

/**
 * Pins the credential rule the review caught missing: a `/j/:token` call carries the job-link
 * token as ITS OWN header, and the module-level interceptor's session token — configured here on
 * purpose, as if a technician were ALSO signed in — must not appear on the wire in its place.
 *
 * This exercises the REAL `configureApiClient`/interceptor from `@sethu/api-client`, not a mock of
 * it: only `fetch` is stubbed, so a regression in the interceptor's header-precedence rule (not just
 * in job.api.ts's own code) would fail this test too.
 */
describe("job.api break-glass credential", () => {
  afterEach(() => {
    // The interceptor is a genuine module-level singleton (that is the whole point of this test) —
    // reset it so one test's configureApiClient call cannot leak into the next.
    client.interceptors.request.clear();
    client.interceptors.response.clear();
  });

  it("attaches the job-link token to fetchJob even when a session is also active", async () => {
    configureApiClient({
      baseUrl: "https://example.test",
      // A session IS configured here on purpose — this is exactly the scenario a naive interceptor
      // breaks. The break-glass call must win regardless.
      getToken: () => SESSION_TOKEN,
    });

    let capturedAuthorization: string | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        capturedAuthorization = request.headers.get("Authorization");
        return new Response(
          JSON.stringify({
            booking_id: "bk-1",
            state: "ASSIGNED",
            allowed_actions: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await fetchJob(JOB_TOKEN);

    expect(capturedAuthorization).toBe(`Bearer ${JOB_TOKEN}`);
  });

  it("does the same for a job action, not only the initial fetch", async () => {
    configureApiClient({
      baseUrl: "https://example.test",
      getToken: () => SESSION_TOKEN,
    });

    let capturedAuthorization: string | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        capturedAuthorization = request.headers.get("Authorization");
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    await applyJobAction(JOB_TOKEN, "bk-1", "DEPART");

    expect(capturedAuthorization).toBe(`Bearer ${JOB_TOKEN}`);
  });

  it("also attaches the job-link token in the common case — no session at all", async () => {
    // The realistic break-glass scenario: a technician who cannot sign in has no session token to
    // race against. This pins that this case worked BEFORE the interceptor fix too — the fix is for
    // the "also signed in" case above, not a prerequisite for this one.
    configureApiClient({
      baseUrl: "https://example.test",
      getToken: () => null,
    });

    let capturedAuthorization: string | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        capturedAuthorization = request.headers.get("Authorization");
        return new Response(
          JSON.stringify({ booking_id: "bk-1", state: "ASSIGNED", allowed_actions: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await fetchJob(JOB_TOKEN);

    expect(capturedAuthorization).toBe(`Bearer ${JOB_TOKEN}`);
  });
});
