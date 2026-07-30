# packages/domain (@sethu/domain)

Scope: Framework-free domain vocabulary — enums mirroring backend constants verbatim, branded IDs, pure helpers (money formatting).
Purpose: One shared vocabulary so no app compares against raw string literals; values stay in lockstep with backend/internal enums (drift-guarded server-side).
**MONEY HAS TWO OUTPUT SHAPES — do not confuse them.** `formatPaise` is for DISPLAY ("₹599.00");
`paiseToRupeeString` is the SEND format the backend's `money.FromRupees` accepts ("599.00") and must never
reach a screen. `formatRupeeString` handles the contract fields that arrive as bare decimal strings
(`PaymentResponse.amount`, `SummaryResponse.quoted_total`). The customer app shipped four screens using the
send format for display before an end-to-end walkthrough caught it.

Contents: src/ enum/type modules + barrel — `booking.ts` (the thirteen states, terminal and
committed sets, the D4 history grouping, `parseBookingState`), `ids.ts`, `money.ts`.

The booking module holds PRESENTATION vocabulary only. The backend's state machine is the sole
authority on what transition is legal, and every action button in every app is driven by the
server's `allowed_actions` — never by a table in here. Two entries earn their keep by being
counter-intuitive: CANCELLED is **not** terminal (the rescue console's cancel-undo compensates
CANCELLED → ESCALATED), and `bookingHistoryGroup` returns `"hidden"` for CANCELLED/FAILED because
D4 says a customer never sees a graveyard of cancellations.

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
