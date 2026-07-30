# apps/customer/src/features/history

Scope: The Bookings tab — what is happening now, and what was done.

## Business logic

- **Two tabs, not three.** D4 is explicit: the customer's list is about what is happening and what was
  done, never a graveyard of cancellations. `CANCELLED` and `FAILED` are **dropped**, using
  `bookingHistoryGroup` from `@sethu/domain` so that decision lives in one place. Those rows still exist
  server-side for ops, finance and audit.
- **The two empties are distinct.** "Nothing in progress" is normal; "nothing ever completed" is a
  different fact. One shared message would blur them.
- **`quoted_total` is a pre-formatted STRING**, not paise, and renders verbatim. Parsing a formatted
  string in order to reformat it is how a currency symbol gets doubled.
- **Rows with no id or no readable state are dropped** — a card that cannot be opened or described is
  worse than one fewer row.

## CONTRACT GAP — do not paper over it with N+1

`SummaryResponse` carries **no technician name and no payment status**. The plan's B1 step 4 was meant to
add both and was never done. Showing either per row would need a `getBooking` **and** a `getPayment` for
every row — 2N+1 requests for one screen, on a customer's mobile data. The list therefore shows what the
summary honestly contains. **Widening `SummaryResponse` server-side is what unlocks more.**
