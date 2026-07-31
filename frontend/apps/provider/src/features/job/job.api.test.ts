import { afterEach, describe, expect, it, vi } from "vitest";
import { client, configureApiClient } from "@sethu/api-client";

import { applyJobAction, applySessionJobAction, fetchJob, fetchJobForSession } from "./job.api";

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

/**
 * THE MIRROR IMAGE of the suite above. Task 13 gave the job screen a second, session-authenticated
 * route (`/jobs/:bookingId`) alongside the break-glass one — this is the same regression risk in the
 * other direction: a session-route call that forgot to omit its own header (or, worse, still
 * attached a hardcoded job token) would 401 every technician who reaches a job from Today, or worse,
 * silently leak a stale job-link token onto a session request. Same technique as above: only `fetch`
 * is stubbed, so this exercises the real `configureApiClient` interceptor, not a stand-in for it.
 */
describe("job.api session credential", () => {
  afterEach(() => {
    client.interceptors.request.clear();
    client.interceptors.response.clear();
  });

  it("attaches the SESSION token to fetchJobForSession — never a job-link header", async () => {
    configureApiClient({
      baseUrl: "https://example.test",
      getToken: () => SESSION_TOKEN,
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

    await fetchJobForSession("bk-1");

    expect(capturedAuthorization).toBe(`Bearer ${SESSION_TOKEN}`);
  });

  it("does the same for a session job action, not only the initial fetch", async () => {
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

    await applySessionJobAction("bk-1", "DEPART");

    expect(capturedAuthorization).toBe(`Bearer ${SESSION_TOKEN}`);
  });

  // THE TELLING CASE. If `fetchJobForSession`/`applySessionJobAction` ever attached their OWN
  // header (a leftover job token, an empty-string bearer, anything), this would still show SOME
  // Authorization value even with no session configured. Asserting null, not merely
  // `!== undefined`, is what pins "this call sets no header of its own" rather than merely "this
  // call happens to carry the right one when a session exists".
  it("attaches no Authorization header at all when there is no session to read", async () => {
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

    await fetchJobForSession("bk-1");

    expect(capturedAuthorization).toBeNull();
  });
});

/**
 * IMPORTANT-4's regression test. `onUnauthorized` is `@sethu/api-client`'s GLOBAL response
 * interceptor, firing on ANY 401 — including a break-glass call on `/j/:token`. Before the fix, a
 * signed-in technician who tapped an expired or someone-else's job link had THAT call's 401 tear
 * down their live session (`onUnauthorized` calls `signOutAndUnregisterDevice()` in the real app),
 * even though only the one-off link was invalid, not the session. Exercises the REAL
 * `configureApiClient` interceptor, same technique as the suites above — only `fetch` is stubbed.
 */
describe("onUnauthorized and the break-glass credential", () => {
  afterEach(() => {
    client.interceptors.request.clear();
    client.interceptors.response.clear();
  });

  function stub401() {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: "unauthorized", message: "no" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
  }

  it("does NOT invoke onUnauthorized when a break-glass (/j/:token) call gets a 401", async () => {
    const onUnauthorized = vi.fn();
    // A session is configured too, on purpose — the failure this guards against is exactly a
    // signed-in technician's break-glash call 401ing and tearing down that live session.
    configureApiClient({
      baseUrl: "https://example.test",
      getToken: () => SESSION_TOKEN,
      onUnauthorized,
    });
    stub401();

    await fetchJob(JOB_TOKEN).catch(() => undefined);

    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("DOES invoke onUnauthorized when a session call gets a 401 — existing behaviour must not change", async () => {
    const onUnauthorized = vi.fn();
    configureApiClient({
      baseUrl: "https://example.test",
      getToken: () => SESSION_TOKEN,
      onUnauthorized,
    });
    stub401();

    await fetchJobForSession("bk-1").catch(() => undefined);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

/**
 * LATENT-BUG regression test (found in re-review of the fix above). `client.interceptors.*.use()`
 * STACKS — a second `configureApiClient` call used to leave the FIRST call's request interceptor
 * registered too. That is silently catastrophic combined with the WeakSet fix above: by the time a
 * SECOND request interceptor runs, the FIRST one has already attached the session `Authorization`
 * header, so the second interceptor's `request.headers.has("Authorization")` check sees it and
 * (mis)files the request as self-authenticating — which makes the response interceptor skip
 * `onUnauthorized` for a genuinely expired SESSION, not just a break-glass credential. Not reachable
 * today (every app calls `configureApiClient` once, at boot), but nothing stopped a second call — a
 * test harness, a hot reload, a future multi-tenant boot.
 *
 * FAILS AGAINST THE PRE-FIX CODE. Before `configureApiClient` cleared both interceptor lists first,
 * calling it twice (same as this test) left two stacked request interceptors; a session call's 401
 * was misclassified as self-authenticating and `onUnauthorized` was never called. Verified by
 * temporarily reverting the two `.clear()` calls in `packages/api-client/src/index.ts` and
 * re-running: `onUnauthorized` recorded zero calls below.
 */
describe("configureApiClient is idempotent", () => {
  afterEach(() => {
    client.interceptors.request.clear();
    client.interceptors.response.clear();
  });

  it("still invokes onUnauthorized for a session 401 after being configured twice", async () => {
    const onUnauthorized = vi.fn();
    const options = {
      baseUrl: "https://example.test",
      getToken: () => SESSION_TOKEN,
      onUnauthorized,
    };

    // The trap: a hot reload, a test harness, or a future multi-tenant boot calling this twice.
    configureApiClient(options);
    configureApiClient(options);

    let capturedAuthorization: string | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: Request) => {
        capturedAuthorization = request.headers.get("Authorization");
        return new Response(JSON.stringify({ code: "unauthorized", message: "no" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    await fetchJobForSession("bk-1").catch(() => undefined);

    // Exactly one Authorization header, not doubled up by two stacked request interceptors.
    expect(capturedAuthorization).toBe(`Bearer ${SESSION_TOKEN}`);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
