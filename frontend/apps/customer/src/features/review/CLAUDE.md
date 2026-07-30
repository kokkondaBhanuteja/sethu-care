# apps/customer/src/features/review

Scope: Rating a completed booking.

## Business logic

- **The rating feeds `identity.RecomputeTechnicianRating`** — what a customer taps here becomes a
  technician's score. That is why the stars are a `radiogroup` at 44px each: a mis-tap is not a minor
  annoyance.
- **The comment is optional and the rating is not.** Forcing a written review in order to submit produces
  a five-star tap and no signal at all.
- **An empty comment is omitted from the body**, not sent as `""`, so an absent review is absent in the
  data rather than an empty string somebody later has to interpret.
- **`ReviewBody` is props-only.** It was extracted from `ReviewScreen` precisely so it could be storied —
  a component that owns its own mutation can only be reviewed by faking a transport.
