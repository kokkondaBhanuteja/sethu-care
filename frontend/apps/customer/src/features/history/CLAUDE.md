# apps/customer/src/features/history

Scope: The Bookings tab — what is happening now, and what was done.

## Business logic

- **Two tabs, not three.** D4 is explicit: the customer's list is about what is happening and what was
  done, never a graveyard of cancellations. `CANCELLED` and `FAILED` are **dropped**, using
  `bookingHistoryGroup` from `@sethu/domain` so that decision lives in one place. Those rows still exist
  server-side for ops, finance and audit.
- **The two empties are distinct.** "Nothing in progress" is normal; "nothing ever completed" is a
  different fact. One shared message would blur them.
- **`quoted_total` is a BARE DECIMAL STRING** ("599.00"), not paise and not formatted. It needs
  `formatRupeeString`, or the row reads as a number with no unit.
- **Rows with no id or no readable state are dropped** — a card that cannot be opened or described is
  worse than one fewer row.

## Why technician name and payment status are on the SUMMARY

`SummaryResponse` carries both (B1 step 4). That is deliberate and load-bearing: showing either per row
from the detail would need a `getBooking` **and** a `getPayment` for every row — 2N+1 requests for one
screen, on a customer's mobile data. One widened list query replaces all of it.

**Only PAID/CAPTURED is surfaced.** A `PENDING` status, or an absent one because no collection exists
yet, says nothing rather than inventing a state — "is it paid?" is the question a customer opens this
list to answer, and any other answer is noise.
