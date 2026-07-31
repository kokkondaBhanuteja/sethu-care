# apps/provider/src/features/auth

Scope: Phone → OTP → session. The only way a technician session comes into existence in this app.
This is what replaced slice 1's SMS-link-as-credential: see `apps/provider/CLAUDE.md` and
`src/lib/jobToken.ts` for what stayed and why.

Purpose: Sign a technician in once, by phone and OTP, and keep them signed in — rather than issuing
a fresh per-job link. Every failure here means a technician cannot start their day, so the screen is
two deliberate steps rather than one form (mirrors `apps/customer/src/features/auth`).

## Contents

| File                     | Responsibility                                                              |
| ------------------------ | ----------------------------------------------------------------------------- |
| `auth.phone.ts`          | Phone/OTP-length normalisation and validation — duplicated from the customer app's file, not promoted (see its own comment) |
| `auth.jwt.ts`            | Reads the `sub` claim (technician id) off the freshly-issued token — the verify response itself carries no id |
| `auth.types.ts`          | `VerifyOtpResult` (what `toSession` accepts) and `TechnicianSession` (what it produces)        |
| `auth.api.map.ts`        | `toSession` — the one place a session is allowed to come into existence, or refused             |
| `auth.api.ts`            | The only data boundary: `sendLoginCode`, `verifyLoginCode`. Sends `audience: "technician"`       |
| `session.store.ts`       | zustand + the `@sethu/core` storage adapter, under the provider-specific `sethu.provider.session` key |
| `SignInBody.tsx`         | Dispatches to `PhoneStep`/`CodeStep` — props only                                               |
| `PhoneStep.tsx`          | Phone-entry step — props only                                                                   |
| `CodeStep.tsx`           | Code-entry step — props only                                                                    |
| `SignInScreen.tsx`       | Mutations, the session write, and where to go afterwards                                        |
| `SignInBody.stories.tsx` | Phone entry, invalid phone, OTP entry, invalid code, rate-limited, submitting, dev-code echo     |

`SignInBody` was split into three files (dispatcher + two steps) rather than the customer app's
single file, which is already over the 150-line cap this repo holds every `.tsx` to — adding the
rate-limited branch here would have pushed a single-file version further over, not closer.

## Two things that are load-bearing, not stylistic

**The verify response has no user id.** `backend/internal/httpapi/auth.go`'s `verifyResponse` is
`{token, role, name}` — nothing else, by design (huma's `FieldsOptionalByDefault` makes even these
optional on the wire). The technician's id exists only inside the signed token, as the JWT's `sub`
claim (`backend/internal/auth/jwt.go`). `auth.jwt.ts`'s `subjectFromToken` reads it back out WITHOUT
checking the signature — safe here specifically because this is our own token, moments after
`/auth/verify` minted it, and every later request is still verified server-side on the bearer token
itself. It is never used to make an authorization decision.

**`audience: "technician"` on verify.** The backend treats a technician audience as find-only
(Task 1 of this plan): an unknown phone is refused and no account is written. Without it, a
technician who mistypes a digit would silently get a junk customer account and an empty app instead
of a clean refusal. `sendLoginCode`/`requestOtp` do NOT send an audience — the backend's `OtpRequest`
has no such field; the refusal happens at verify, when the phone is actually looked up.

## Business logic

- **Persist the session BEFORE navigating.** Navigating first races `RequireSession` on the
  destination, which reads a session that has not been written and bounces the technician straight
  back here.
- **`toSession` refuses a half-present response.** Every generated field is optional; a session
  built without a token, a technician id, or the TECHNICIAN role would fail later, somewhere
  unrelated, as a mystery 401.
- **The role check is defence in depth**, not the primary gate — it catches a correctly-provisioned
  CUSTOMER opening the technician app (a support call), behind the backend's own audience rule.
- **A rejected code clears the cells**, so the next attempt starts from an empty row.
- **Rate-limiting gets named copy**, not the generic error sentence — see `CodeStep.tsx`.
- **No back affordance on the phone step.** Unlike the customer app, there is no anonymous browsing
  behind sign-in to return to; back only makes sense from the code step, back to the phone step.
- **`devCode` renders only in a dev build** and the server only sends it when `SETHU_DEV_OTP=true`.

## Dependencies

`@sethu/ui-web` (`OtpInput`, `Button`, `Input`, `Label`, `AppBar`, `MobileShell`), `@sethu/core`
(`loadPreference`/`savePreference` — NOT `useSession`, which is the customer/admin session; this
feature owns its own store because the shape differs, see `session.store.ts`), `@sethu/api-client`,
`../../components/states/ErrorState`, `../../routes/routes.constants`.

The `provider` i18n namespace ships English placeholders for hi/te (recorded exception, same shape
as the `live` namespace) — see `packages/i18n/CLAUDE.md`.

## Boundaries

- `SignInBody`/`PhoneStep`/`CodeStep` stay props-only: a story that has to fake a session store is a
  mock with another name.
- No sibling-feature imports. No cross-app import of `apps/customer`'s `auth.phone.ts` — see that
  file's comment on why it is duplicated, not promoted, in this change.

## Impacted modules

`RequireSession` (its `state.from` contract), `App.tsx`'s `/sign-in` route, and every guarded route,
all of which depend on the session this feature writes.
