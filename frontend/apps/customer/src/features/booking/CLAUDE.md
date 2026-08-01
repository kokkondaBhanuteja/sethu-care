# apps/customer/src/features/booking

Scope: The in-progress booking draft, and the confirm step that turns it into a real booking.

## Contents

`draft.store.ts` (the persisted draft), `booking.api.ts` (the two-call placement), `ConfirmScreen.tsx`.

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

## Why the draft is PERSISTED, not React state

Tapping Book sends an anonymous customer through a full route change to sign-in. If the WebView is
evicted while they read the OTP in their SMS app, in-memory state is gone — and they return signed in to
a confirm screen with nothing selected and no idea what they lost. A draft missing a service, variant or
price is discarded entirely rather than half-restored: a confirm screen with a price but no variant is
worse than starting again.

## Boundaries

`ConfirmScreen` waits for `isHydrated` before deciding there is no draft, or a reload mid-flow tells a
customer they have no booking in progress when they do.

The summary rows center at `max-w-2xl` on a wide viewport (visual-design pass), matching the address
screen's reading width — this is the last screen of a single-column funnel, not a place for a grid.
