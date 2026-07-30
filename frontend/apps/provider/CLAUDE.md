# apps/provider

Scope: The provider (technician) surface. **In slice 1 this app is ONE PAGE**: the job opened from an SMS
link. The full tabbed provider app — availability, live location, earnings, cash settlement — is slice 2,
and this tree is where it lands.

Purpose (slice 1): let an assigned technician drive one job — depart, arrive, photograph the work, mark it
done, or escalate when it cannot be done. Flows: `docs/workflows/provider-workflow.md`.

Purpose (slice 2): the rest of the above.

## Slice 1 shape

| Path                          | What it is                                                      |
| ----------------------------- | --------------------------------------------------------------- |
| `src/lib/jobToken.ts`         | Reads the credential out of the URL. Persists **nothing**.       |
| `src/features/job/job.api.ts` | The only data boundary: fetch, transition, photo upload          |
| `src/features/job/downscale.ts` | Canvas resize before upload                                    |
| `src/features/job/JobBody.tsx` | The page — props only                                           |
| `src/features/job/JobScreen.tsx` | Data owner: the query, the mutations, the camera input        |
| `src/App.tsx`                 | Two routes: `/j/:token` and an invalid-link catch-all            |

**WEB-ONLY BUILD in slice 1.** `ios/` and `android/` are untouched and no `cap sync` is run — the SMS link
opens in whatever browser the technician has. The native projects stay committed for slice 2.

## Why this is a separate app, not a route in apps/customer

`configureApiClient` installs a **module-level** request interceptor. A job page inside the customer bundle
would have to reassign that shared global to swap a session token for a URL token — which is exactly the
shape that attaches the wrong bearer to the wrong request and leaks one customer's booking to another's
technician. A separate bundle gets its own module instance and the question never arises.

## The token is read from the URL and NEVER stored

This link arrives by SMS and is opened on whatever phone is to hand — often shared or borrowed. Persisting
it would leave a live credential for a customer's booking on a device that is not the technician's, long
after the job. Reading it per request from the path means closing the tab genuinely ends the session.

A malformed link fails as a MISSING token (clean "this link is not valid") rather than as a 401, which
would read like the job had been reassigned. Every real failure — unknown, revoked, expired, reassigned —
shows one identical message, matching the backend's own choice: telling an unauthenticated caller which
check failed lets them probe for live tokens.

## RECORDED EXCEPTION: one raw `fetch`

The "no raw fetch" boundary below has exactly one exception, and it is deliberate. Work photos go
`signPhotoUpload` → **raw POST to Cloudinary** → `recordPhoto`. The generated client describes our API; it
cannot describe a third party's upload endpoint. Routing the bytes through our own backend instead would
put every photo of every job across our servers for no benefit — a signed direct upload exists precisely so
they do not. The upload URL is built from the `cloud_name` in the signature response; that response carries
credentials, not a URL.

The photo is **recorded only after the bytes are stored**. Recording first would leave the booking pointing
at a photo that does not exist — worse than no photo, because the manual-completion evidence gate counts it.

## Other rules

- **Every button comes from the server's `allowed_actions`.** No client-side state machine.
- **ESCALATE is always visible while the job is live**, never in an overflow menu. When a technician cannot
  proceed — nobody home, wrong part, an unsafe situation — it is the only thing between them and
  abandoning the job silently.
- **Photos are downscaled to 1600px before upload.** A 12MP phone JPEG is 3–6 MB, and the person uploading
  it is standing in a stairwell on 3G. A resize failure returns the ORIGINAL rather than blocking: a slow
  upload beats no record of the work.
- **`capture="environment"`** asks for the rear camera rather than a gallery picker — the technician is
  photographing what is in front of them.
- **The customer's phone is a real `tel:` link.** Someone locked outside a building should not have to copy
  a number into their dialler.

## DEPLOYMENT RISK — read before shipping

`/j/*` needs an **SPA fallback** on whatever serves this build. Without it every SMS link 404s on first
load — the link arrives by SMS and is opened cold, so the host's first sight of that path is a full page
load, not a client-side route. That is the entire product for the technician, and nothing in this repo
will catch it: the build succeeds, the tests pass, and it fails only in production.

`public/_redirects` covers Netlify and Cloudflare Pages and is inert elsewhere, so it costs nothing to
keep. **If you deploy anywhere else, configure the equivalent** — the file lists nginx, Caddy, Vercel,
Apache and S3+CloudFront forms.

## Dependencies

`@sethu/{api-client,core,domain,i18n,tokens,ui-web}`, react-router, @tanstack/react-query, lucide-react.
`@capacitor/*` stays for slice 2.

Boundaries: never import other apps; **no raw fetch except the recorded Cloudinary upload above**; no
hardcoded text or visual values; camera and location integrations go through `src/lib/`, not inline.

Impacted modules: the technician's entire slice-1 experience, and the `jobs` i18n namespace (which has real
hi/te translations, unlike `live`).
