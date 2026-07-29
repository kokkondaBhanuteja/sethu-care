# internal/joblink — CLAUDE.md

## Purpose
The per-job credential a technician receives by SMS. Slice 1 has no technician app: dispatch
assigns a job automatically and the technician gets a text with a link to a single page. The token
in that URL is the entire authentication — there is no login.

## Responsibilities
- `IssueIfAbsent(bookingID)` — mint a link for the booking's assigned technician, unless a live one
  already exists for that same technician.
- `Resolve(token)` — turn a token into a `Grant{BookingID, TechnicianID}`, or refuse it.
- `RevokeForBooking(bookingID)` — kill the live link.

## Owns
`job_links`. Queries in `db/queries/joblinks.sql`.

## Allowed Dependencies
`storage/sqlcgen`, stdlib (`crypto/rand`, `crypto/sha256`, `encoding/base64`), `pgx`, `google/uuid`.

## Forbidden Dependencies
`httpapi`/`huma`/`config` (TTL is passed in), `booking`, `notifications`. It reads the bookings row
through sqlcgen because it needs the current technician, but it never commands a booking and never
sends anything — the consumer in `internal/app` does that.

## Why a table and not a JWT
Three properties a signed token cannot give:

- **Revocation.** The credential lives forever in a handset's message history. It must die when the
  job is reassigned. A JWT is valid until it expires, full stop.
- **Scope.** `auth.AuthedUser` carries an id and a role and nothing else, so a JWT minted for a
  technician would authorise *every* job they will ever hold — a password sent by SMS.
- The denormalised `technician_id`, which is what makes reassignment self-enforcing.

## Reassignment is self-enforcing — do not add a hook for it
`Resolve` compares `job_links.technician_id` against the booking's CURRENT `technician_id`. Moving
a booking to `SEARCHING` or `ESCALATED` nulls that column (`ApplyBookingTransition`), so the moment
a job is taken off a technician their link stops resolving — with no revoke call anywhere in the
rescue path and no coupling between this package and that one.

The unique index is handled too: `IssueIfAbsent` revokes a live link belonging to a *different*
technician before minting, so the next `booking.assigned` frees the slot on its own. There is no
need for the reassignment path to call `RevokeForBooking` transactionally, and adding one would be
a second mechanism for something already guaranteed.

## Hashing: SHA-256, deviating from otp_challenges
`otp_challenges` bcrypts, correctly — a six-digit code is low-entropy and guessable, so it must be
slow to check. This token is 32 crypto-random bytes. There is nothing to slow down, and bcrypt
would force a table scan on every request instead of an indexed equality.

## Validity is the job's lifecycle, not a clock
`expires_at` is a hygiene backstop so rows do not live forever. It is NOT the rule. A job can run
four hours through basement dead zones, and a link that died on a timer at the moment the
technician came back into signal would be the worst possible failure.

`Resolve` also deliberately ignores the booking's STATE. A link to a finished job resolves fine and
the state machine then offers no legal action — so the page renders a calm read-only summary. That
matters at 9am when a technician is scrolling ten SMS threads for today's job: a wall of "link
expired" reads as a broken account.

## One error, on purpose
`ErrLinkInvalid` covers unknown, malformed, revoked, expired and reassigned alike. The caller is
unauthenticated by definition, and telling them which check failed would let them probe for live
tokens. Transport maps it to a flat 401.

## The transport half — read this before touching `httpapi/huma.go`
`authMiddleware` resolves a job token into `auth.AuthedUser{ID: technicianID, Role: RoleTechnician}`
under the existing context key, so `transitionBooking`, `signPhotoUpload`, `recordPhoto` and
`listPhotos` work unchanged and `booking.CanPerform`'s technician allow-list is already the right
set of actions.

**That move is only safe because eligibility is a DEFAULT-DENY ALLOWLIST.** A synthesized technician
also satisfies every other route gated on `RoleTechnician`, and `/me/jobs` and `/me/location` carry
no booking id to scope against — whoever held one SMS link could otherwise have listed every other
job that technician holds and overwritten their live location. Only operations declaring
`jobLinkMetadata` accept a job token; everything else refuses it. `joblink_auth_test.go` pins that.

## Common Mistakes
- Adding a job-link-eligible operation without a booking `{id}` to scope against.
- Inferring the token type from shape (dots) instead of the `jt_` tag.
- Writing the URL into `notification_log` — it is a bearer credential, same rule as an OTP.
- Reusing `booking.assigned` as the notification event type: `notification_log` is unique on
  `(booking_id, event_type)` and the customer's message already holds that pair, so the technician's
  SMS would be silently swallowed.
