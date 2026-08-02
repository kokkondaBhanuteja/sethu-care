# internal/providerops — CLAUDE.md

## Purpose
The admin console's supply side: the provider roster and profile read models, the standing
writes (suspend / block / force-offline / restore), and the provider-application pipeline
(approve / reject / request documents). The consumer twin of `ops` that OWNS tables: where
`ops` composes read models over other modules' aggregates, providerops does the same for
reads but also owns the admin-imposed provider state.

## Responsibilities
- `Roster(RosterInput)` — derived live statuses (BLOCKED→offboarded, live SUSPENDED→suspended,
  active booking→on_job, online+fresh→free, else offline; freshness = GREATEST(updated_at,
  last_location_at) within 15 min), segment counts under the search filter, keyset cursor on
  (name, id) with the limit+1 peek, zone shortfall (Go const threshold 3 — no per-zone config
  exists yet), pending-applications summary.
- `Profile(id)` — identity + standing + aggregates from real bookings/reviews: 90-day metrics
  in 8 buckets (completion, escalation, cancellation, rating, jobs30 — **no onTime**: no
  promised-arrival data exists), today/cycle figures dated by the COMPLETED booking_event.
- `ActiveJobs(id)` — step 3 of the suspend flow; reassignment suggestion via `ops.Candidates`
  (the REAL dispatch ranking) minus the provider in question; EtaMinutes always nil (no ETA engine).
- `Suspend/Block` — one tx: exists → version CAS → every live job resolved or
  `UnresolvedJobsError` (422) → standing upsert → `audit.Record`. Post-commit, reassign-resolved
  bookings are ESCALATEd via `booking.Apply` (best-effort; already-moved is success).
- `ForceOffline` — version bump + `identity.SetAvailabilityIn(tx, …, false)` + audit, one tx.
- `Restore` — SUSPENDED/BLOCKED → ACTIVE (else `ErrNotRestricted` 422), audited.
- `SelfState(id)` — the technician's OWN view: availability + standing enum. **Returns the standing
  enum only** — never the reason code, never the note. `SuspendReason` includes `fraud_suspected`
  and the note is ops free-text, so echoing either tips off a technician under investigation.
  `on_leave` is absent because nothing writes it. Serves `GET /me/profile`.
- `SetAvailability(id, online)` — the technician's OWN online/offline toggle, serving
  `POST /me/availability`. Going online is refused with `ErrNotAvailableForDuty` (422, no
  reason/note — same rule as `SelfState`) while a BLOCKED or LIVE-SUSPENDED (`suspended_until`
  still in the future) standing stands, mirroring `dispatch.sql`'s own
  `ListDispatchCandidates` exclusion exactly. Going offline is never refused. Delegates the
  actual write to `identity.SetAvailabilityIn` — this package still never writes
  `technicians` itself. Lives here (not in `httpapi` or `identity`) because `identity` is a
  core and must not import this consumer, and the standing check is business logic that must
  not live in the transport layer.
- Applications: `Applications` (oldest-first keyset queue), `Application` (review with
  SERVER-computed `ApprovalBlockers` + derived `AutoValidation` — only checks with real data:
  EXPIRY, OCR; never BLUR), `Approve` (blockers clear → `identity.ProvisionTechnician` in the
  same tx → the applicant can OTP-login immediately), `Reject` (≥20-char note, terminal),
  `RequestDocuments` (missing rows + awaiting_docs).

## Owns
`provider_admin_states` (current standing + the provider-mutation version token; absence =
ACTIVE at version 0; history is audit_logs), `provider_applications`,
`provider_application_categories`, `provider_application_documents`. Queries in
`db/queries/provider.sql`.

## Allowed Dependencies
`identity` (provisioning + availability, via tx-aware methods), `ops` (candidate ranking),
`booking` (ESCALATE command), `audit`, `storage(+sqlcgen)`, `money`, stdlib, `pgx`, `google/uuid`.

## Forbidden Dependencies
`httpapi`/`huma`/`config`; `ledger`. Never writes users/technicians/bookings directly — those
writes go through their owning services.

## Contains
- `providerops.go` — `Service`, `NewService(pool, identity, ops, booking)`, the error family:
  `ErrProviderNotFound`/`ErrApplicationNotFound` (404), `ErrInvalidCursor` (400),
  `StaleVersionError` (409, VERSION_CONFLICT body), `AlreadyDecidedError` (409,
  ALREADY_DECIDED body), `UnresolvedJobsError`/`ApprovalBlockedError`/`ErrDurationRequired`/
  `ErrNotRestricted`/`ErrNoteTooShort`/`ErrNoDocumentsRequested`/`ErrNotAvailableForDuty` (422),
  `ErrApplicationDecided` (409).
- `enums.go` — drift-tested persisted enums: `Standing` (UPPER), `SuspendReason`,
  `ApplicationStatus`, `RejectReason` (lowercase — stored as the FROZEN admin contract spells
  them, on purpose), `DocumentType` (UPPER codes), `DocumentValidation`; plus derived
  (non-persisted) vocabularies `ProviderStatus`, `JobStage`, `JobResolution`, `BlockerCode`,
  `AutoCheckCode`.
- `roster.go`, `profile.go`, `standing.go`, `applications.go` — as above.

## Best Practices
- Suspension/block must keep the unresolved-jobs gate — never land a standing change that
  strands a live booking silently.
- The eligibility consequence lives in `ops.sql ListCandidateTechnicians` (NOT EXISTS over
  provider_admin_states) — keep the exclusion and the standing vocabulary in sync.
- Every standing/application write is one `storage.InTx` with the CAS and its `audit.Record`.
- New enum value = Go constant + migration CHECK + `internal/schema/drift_test.go` entry, same PR.

## Common Mistakes
- Deriving roster status in more than one place — the CASE lives in `provider.sql` (roster,
  counts, zone supply, profile all share it verbatim); change all four together.
- Writing `technicians.is_online` here instead of through `identity.SetAvailabilityIn`.
- Treating a version-0 provider (no standing row) as missing — absence is ACTIVE at version 0.
- Claiming data that does not exist: documents/flags on the profile are honestly empty, ETA is
  nil, onTime does not appear. Do not invent them; build their sources first.
- Treating an EXPIRED suspension (`suspended_until` in the past) as still restricted in
  `SetAvailability` — `dispatch.sql` itself lets it lapse, so the availability gate must too;
  only BLOCKED and a still-live SUSPENDED refuse.
- `Suspend`/`Block` deliberately do NOT force the technician offline (only `ForceOffline`
  does) — a suspended-but-online row is not misleading in practice, since every derived
  status the console shows (`roster.go`'s CASE, shared with `profile.go`) checks standing
  BEFORE `is_online` and dispatch excludes on standing alone. Do not "fix" this by wiring
  `SetAvailabilityIn(false)` into `imposeStanding` without re-reading this reasoning — it
  would silently change an existing, audited admin action's behaviour.
