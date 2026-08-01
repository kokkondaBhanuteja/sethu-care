# apps/customer/src/features/booking

Scope: The in-progress booking draft, and the confirm step that turns it into a real booking.

## Contents

| File                          | Responsibility                                                            |
| ------------------------------ | -------------------------------------------------------------------------- |
| `draft.store.ts`               | The persisted draft                                                       |
| `booking.api.ts`                | The two-call placement — `createDraftBooking`, `confirmBooking`           |
| `usePlaceBooking.ts`            | The two-call RULE, as a hook — see below. Extracted out of `ConfirmScreen.tsx` so that file stays layout-sized (≤150 lines) |
| `ConfirmScreen.tsx`             | Layout + the checkout pricing preview (see "The quiet subscription" below) |
| `BookingPriceSummary.tsx` + `.stories.tsx` + `.test.tsx` | The one place a struck-through list price is ever allowed to render |
| `discountPreview.test.ts`       | Pins `@sethu/domain`'s `applyDiscountBps` against the backend's own worked rounding proof |

## THE TWO-CALL RULE — the least obvious thing in this app

Confirming is **two** server calls: `createBooking` (which makes a DRAFT and **accepts** an
`Idempotency-Key`) and then a `CONFIRM` transition (which **accepts none**). A failure between them
leaves a booking created but unconfirmed. A naive retry would create a **second booking and dispatch two
technicians to one address.**

So:

1. The booking id is persisted **the instant step one succeeds — before `CONFIRM` is attempted.**
2. A retry that finds an id **resumes at `CONFIRM`** rather than repeating step one.
3. The idempotency key is derived from the draft, so the same intent carries the same key and the server
   returns the original booking. The Postgres-backed store (B5) is what makes that hold without Redis.
4. `createDraftBooking` and `confirmBooking` are exported **separately**, not wrapped in one convenience
   function, so a caller cannot accidentally repeat step one.

`CONFIRM` itself needs no key: it is legal only from `DRAFT`, so a second attempt is refused by the state
machine as an illegal transition rather than doing anything twice.

`usePlaceBooking.ts` holds this rule as a hook (`{ draft, onBookingIdCreated, onPlaced }` in,
`{ place, isPlacing, error }` out): `ConfirmScreen.tsx` supplies `onBookingIdCreated={setBookingId}`
(the draft store's own setter) and an `onPlaced` that clears the draft and navigates. The rule itself
— resume vs. repeat, the derived idempotency key — is unchanged; only its home moved.

## The quiet subscription — the ONE place a struck-through list price may appear

Full design: `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`. Per its Surfaces
table, checkout is the only screen where a member sees the discount at all — home, catalog and
service detail all show list price to everyone, and this screen must show it too for a non-member.

- **`ConfirmScreen` reads `useSubscription()` (`queries/`) and computes `totalPaise =
  applyDiscountBps(listPaise, membership?.discountBps ?? 0)`** (`@sethu/domain`). For a non-member,
  or a read that is loading or failed, `membership` is `null`, `discountBps` falls back to `0`, and
  `applyDiscountBps(x, 0) === x` — so `totalPaise` and `listPaise` are numerically EQUAL, which is
  the only signal `BookingPriceSummary` uses to decide whether to render the struck-through list
  price at all (`totalPaise < listPaise`, never a separate "is this customer a member" flag). A
  non-member's render tree therefore never contains a strikethrough element in the first place —
  not one hidden by CSS. See `BookingPriceSummary.test.tsx`'s equal-amounts case.
- **This is a PREVIEW, not the authoritative number.** The backend only resolves and returns the
  real `quoted_total_paise`/`list_total_paise` inside `createDraftBooking`'s own call
  (`internal/booking`'s `Create`), which does not run until "Place booking" is tapped — after this
  screen has already shown the total. The preview is provably identical to what `Create` will
  return for the same list price and discount bps — `discountPreview.test.ts` and
  `backend/internal/money/money_test.go`'s `TestDiscountMatchesFrontendPreview` assert the EXACT
  SAME table of `(listPaise, bps) → expected paise` independently on each side (see
  `@sethu/domain`'s CLAUDE.md for why this duplication exists at all and the tracked quote-endpoint
  follow-up that would remove it). Every screen reached AFTER a booking exists (live tracking,
  history) renders the booking's own authoritative total instead — this function is never used
  there, and must not be.
- **No "you saved ₹X" messaging, anywhere.** The design doc is explicit: honour the discount
  visibly, never advertise it. `BookingPriceSummary` shows two numbers (struck-through list,
  discounted total); it states no saving, no percentage, no callout.

## Why the draft is PERSISTED, not React state

Tapping Book sends an anonymous customer through a full route change to sign-in. If the WebView is
evicted while they read the OTP in their SMS app, in-memory state is gone — and they return signed in to
a confirm screen with nothing selected and no idea what they lost. A draft missing a service, variant or
price is discarded entirely rather than half-restored: a confirm screen with a price but no variant is
worse than starting again.

## Boundaries

`ConfirmScreen` waits for `isHydrated` before deciding there is no draft, or a reload mid-flow tells a
customer they have no booking in progress when they do.

`ConfirmScreen` imports `queries/useSubscription` (the app-shared read — `features/account` reads the
same hook) — the only app-layer import this feature has beyond `@sethu/*`. `BookingPriceSummary`
takes plain `listPaise`/`totalPaise` numbers and imports nothing subscription-specific at all, so it
has no idea a subscription feature exists; that ignorance is what keeps it trivially reviewable in
Storybook without a session or a query client.

The summary rows center at `max-w-2xl` on a wide viewport (visual-design pass), matching the address
screen's reading width — this is the last screen of a single-column funnel, not a place for a grid.
