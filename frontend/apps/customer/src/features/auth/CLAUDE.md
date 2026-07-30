# apps/customer/src/features/auth

Scope: Phone → OTP → session. The only way a customer session comes into existence in this app.

Purpose: Stand between browsing and booking with as little friction as possible. Every failure here
costs a booking, so the screen is two deliberate steps rather than one form.

## Contents

| File                      | Responsibility                                                        |
| ------------------------- | --------------------------------------------------------------------- |
| `auth.phone.ts`           | Phone normalisation and validation — **the only place** either happens |
| `auth.api.ts`             | The only data boundary: `sendLoginCode`, `verifyLoginCode`             |
| `SignInBody.tsx`          | Both steps — props only                                               |
| `SignInScreen.tsx`        | Mutations, the session write, and where to go afterwards              |
| `SignInBody.stories.tsx`  | Nine states across both steps                                          |

## Two things that are load-bearing, not stylistic

**Phone normalisation must stay in one place.** `users.phone` is `TEXT NOT NULL UNIQUE` with **no
format CHECK** (`db/migrations/00003_identity.sql`), so `9876543210` and `+919876543210` are two
different rows — two accounts and two booking histories for one person with one phone. `toE164` is
called once, at the API boundary. It also absorbs a pasted `+91` or a leading `0` rather than rejecting
input that is perfectly identifiable.

**`state.from` is validated, never trusted.** `RequireAuth` bounces here with the route the customer
wanted, and returning them to it is the whole point — dropping them on home means finding the service
again, which is where a first booking is abandoned. But router state is influenceable by a crafted
link, so `readIntendedRoute` accepts only an in-app absolute path and rejects `//evil.example`, which
is a protocol-relative URL rather than a route. Without that check this screen is an open redirect.

## Business logic

- **Persist the session BEFORE navigating.** Navigating first races the guard on the destination, which
  reads a session that has not been written and bounces the customer straight back here.
- **The role comes from the server**, never assumed to be CUSTOMER. Assuming it would hand a technician
  or an admin a customer session on their own phone.
- **A 200 with no token returns null** rather than being treated as success — otherwise the app is
  "signed in" with nothing to authenticate with and fails on the *next* request instead of this one.
- **Back from the code step returns to the phone step**, not out of sign-in: the intent is to fix the
  number, and leaving would discard the code they are waiting for.
- **A rejected code clears the cells**, so the next attempt starts from an empty row instead of making
  the customer delete six characters first.
- **Resend is disabled with a countdown, not hidden.** A vanished button reads as the app having lost
  the option; the countdown is the explanation.
- **The +91 prefix is shown and fixed.** Every customer is in India, and an editable country code is a
  field to get wrong.
- **Validation waits for ten digits.** Marking the field red on the first keystroke tells someone off
  while they are still typing.
- **`devCode` renders only in a dev build** and the server only sends it when `SETHU_DEV_OTP=true`, so
  it cannot leak a production code — it exists so a local run needs no SMS provider.

## Dependencies

`@sethu/ui-web` (`OtpInput` — already carries `inputMode="numeric"` + `autocomplete="one-time-code"`
and its own tests, `Button`, `Input`, `Label`), `@sethu/core` (`useSession`), `@sethu/api-client`,
`components/states/ErrorState`, `layouts/`, `routes/routes.constants`, `lib/env`.

The `auth` i18n namespace has REAL hi/te translations, not placeholders — this screen is genuinely
trilingual today.

## Boundaries

- `SignInBody` stays props-only: a story that has to fake a session store is a mock with another name.
- No sibling-feature imports. The destination after sign-in arrives as router state.

## Impacted modules

`RequireAuth` (its `state.from` contract), `App.tsx`'s `/sign-in` route, and every guarded route — all
of which depend on the session this screen writes.
