# packages/domain (@sethu/domain)

Scope: Framework-free domain vocabulary — enums mirroring backend constants verbatim, branded IDs, pure helpers (money formatting).
Purpose: One shared vocabulary so no app compares against raw string literals; values stay in lockstep with backend/internal enums (drift-guarded server-side).
**MONEY HAS TWO OUTPUT SHAPES — do not confuse them.** `formatPaise` is for DISPLAY ("₹599.00");
`paiseToRupeeString` is the SEND format the backend's `money.FromRupees` accepts ("599.00") and must never
reach a screen. `formatRupeeString` handles the contract fields that arrive as bare decimal strings
(`PaymentResponse.amount`, `SummaryResponse.quoted_total`). The customer app shipped four screens using the
send format for display before an end-to-end walkthrough caught it.

`applyDiscountBps(listPaise, discountBps)` mirrors the backend's `internal/money.Money.Discount`
EXACTLY (`floor(list × (10000 − bps) / 10000)`, bps clamped to 0..10000) — added for the quiet
subscription (`docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`), whose checkout
screen (`apps/customer/src/features/booking/ConfirmScreen.tsx`) must show a member's discounted
total, list price struck through, BEFORE the booking is created — the one moment the backend
actually resolves and returns the real number. This is a client-side PREVIEW of that number, never a
second source of truth: every screen reached after a booking exists renders the booking's own
authoritative `quoted_total_paise`/`list_total_paise` instead. This package has no test runner of its
own yet — the first consuming app's test suite is where it's pinned.

**THIS IS A GENUINE DUPLICATION OF BACKEND ARITHMETIC, TRACKED, NOT AN ACCIDENT.** Two independent
implementations of the same rounding rule can drift silently — the failure mode is a customer quoted
₹539.10 at checkout and charged ₹540 once the backend actually resolves the discount, and nobody
notices until they complain. Guarded, not eliminated, by a SHARED TEST VECTOR: the exact same table
of `(listPaise, bps) → expected paise` is asserted independently by
`apps/customer/src/features/booking/discountPreview.test.ts` and by
`backend/internal/money/money_test.go`'s `TestDiscountMatchesFrontendPreview`. A literal one-file
fixture both sides read was rejected as impractical — a Go module and a Vite/vitest package share no
build step — so the table is duplicated with a comment on each copy naming the other
("EDIT THIS TABLE ⇒ EDIT THE MATCHING ONE IN ..."). This makes drift fail a TEST on whichever side
changed, instead of reaching a customer, but it does not make the duplication go away.
**THE REAL FIX IS A QUOTE ENDPOINT** — something like `POST /bookings/quote` that runs the exact
same server-side resolution `internal/booking`'s `Create` does, without actually creating a booking,
so the checkout preview stops being a second implementation at all. Left as a follow-up, not built
here, because it is backend + contract + client work well beyond this task's frontend-only scope —
next person to touch this: that is the decision to make, not an accident to discover.

Contents: src/ enum/type modules + barrel — `booking.ts` (the thirteen states, terminal and
committed sets, the D4 history grouping, `parseBookingState`), `ids.ts`, `money.ts`, `order.ts`
(slice C2 — the appliance store's `order.Status`: PENDING/PAID/REFUNDED/CANCELLED,
`isTerminalOrderStatus`, `parseOrderStatus`).

The booking module holds PRESENTATION vocabulary only. The backend's state machine is the sole
authority on what transition is legal, and every action button in every app is driven by the
server's `allowed_actions` — never by a table in here. Two entries earn their keep by being
counter-intuitive: CANCELLED is **not** terminal (the rescue console's cancel-undo compensates
CANCELLED → ESCALATED), and `bookingHistoryGroup` returns `"hidden"` for CANCELLED/FAILED because
D4 says a customer never sees a graveyard of cancellations.

`order.ts` is the much smaller counterpart for a product order's money-side status (mirrors
`backend/internal/order`'s `Status` — distinct from `booking.State`/`BookingState` exactly the way
the backend's own two enums are, see that package's CLAUDE.md). Unlike booking's CANCELLED,
`isTerminalOrderStatus` treats PAID/REFUNDED/CANCELLED as ALL terminal — there is no undo-cancel
compensation on the order side (yet; C4 is returns, not this), so once an order leaves PENDING
there is nothing left to poll for. Consumed by
`apps/customer/src/features/cart/OrderPaymentScreen.tsx`'s poll predicate.

`parseBookingState` exists because huma runs with `FieldsOptionalByDefault = true`, so every field
on every generated response — `state` included — is optional. It returns null rather than guessing
a default: a booking whose state cannot be read must not render as if it were fine.
Business logic: pure mappings only (e.g. state → allowed actions display logic); no I/O, no React.
Dependencies: none (pure leaf).
Boundaries: never import React/DOM/api-client; never invent values the backend doesn't have — new vocabulary lands backend-first, then here, same PR series.

Because the pure-leaf rule forbids importing `@sethu/api-client`, this package cannot re-export the
generated `BookingState` and instead mirrors it. That mirror is only safe because
`apps/admin/src/lib/http/bookingStateContract.ts` — the one place that already depends on both
packages — asserts the two unions are mutually assignable at compile time. If you add a state here,
that file is where divergence from the contract will surface.
Impacted modules: every feature that switches on states/roles/methods.
