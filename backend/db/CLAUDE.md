# backend/db — CLAUDE.md

## Purpose
Schema (`migrations/`), hand-written SQL (`queries/`, compiled by sqlc into
`internal/storage/sqlcgen` — never hand-edit the generated output), and `seed.sql`, the dev/demo
dataset every local Postgres and every developer's customer/provider/admin app runs against.

## `seed.sql` conventions

- **Idempotent + non-destructive, always.** Every block must be safe to run against a database that
  already has real bookings referencing `services`/`service_variants`. That means upserts
  (`ON CONFLICT ... DO UPDATE`/`DO NOTHING`) everywhere, fixed UUIDs for fixture rows (never
  `gen_random_uuid()` in a re-runnable INSERT), and no bare `DELETE` on a table a booking's foreign
  key might reach.
- **Retiring a service or category is `is_active = FALSE`, never `DELETE`.** `services.category_id`
  has no `ON DELETE CASCADE`, and `booking_items`/ledger rows hold real foreign keys into
  `services`/`service_variants` — deleting a row a booking references fails the FK (or worse,
  orphans history if the constraint is ever loosened). `ListActiveCategories`/`ListActiveServices`/
  `ListActiveVariants` (`db/queries/catalog.sql`, consumed by `internal/catalog`) all filter
  `WHERE is_active`, so deactivating is sufficient to remove something from every app without
  touching a single FK. Verify this each time you touch it — the whole point of the flag depends on
  the read path actually respecting it.
- **A new service slug needs a photo.** The customer app's catalogue photography
  (`frontend/apps/customer/src/features/catalog/catalog.images.ts`) is a client-side slug→URL map,
  not a backend column (see that file's own header for why, and the planned follow-up). Adding a
  service here without a matching entry there means it silently rides the shared default photo —
  acceptable only when explicitly decided (see `catalog.images.ts`'s `air-cooler` history), never by
  omission.
- **Categories should earn their heading.** The catalog mapper
  (`frontend/apps/customer/src/features/catalog/catalog.api.map.ts`'s `toSections`) drops any
  category with zero services after grouping — a category seeded with one or two services reads as
  broken once it inevitably loses one, so a category is worth adding only when it can carry a real
  section's worth of services on its own.
- **`assignment_mode` is a real per-service decision, not a default.** `'AUTO'` for jobs the offer
  engine should dispatch (repairs), `'MANUAL'` for logistics-heavy work an admin assigns deliberately
  (installation) — ROADMAP.md §4.5. Do not seed every row with the same value; that erases the one
  column this design exists to make configurable.
- **The demo/App-Review account is load-bearing — never touch it without checking
  `identity.WithDemoAccount`.** The reserved phone (`+919000000008`, paired with the `ops@setucare.in`
  admin account and `SETHU_DEMO_PHONE`/`SETHU_DEMO_OTP` in the environment) is what App Store review
  signs in with; it cannot receive a real OTP. Changing its phone, role, or removing it breaks review
  builds silently until someone tries to sign in.

## `queries/` conventions

- **A projection that lists every column of a table, IN THE TABLE'S OWN ORDER, reuses sqlc's shared
  model struct; anything else mints a per-query `…Row` type.** This bites whenever a migration adds
  a column: `ALTER TABLE … ADD COLUMN` puts the new column LAST, so an existing hand-written
  `SELECT`/`RETURNING` list silently stops matching and every converter typed against the shared
  model stops compiling. Slice C4's `product_units.returned_at` did exactly this to
  `ReceiveProductUnits`/`ListProductUnits`/`MarkProductUnitSold` and `internal/catalog`'s single
  `toProductUnit`. The fix is to append the new column at the END of those lists — not to fork
  three near-identical row types, and not to reorder them for readability.
- **`sqlc` and `goose` install to `$(go env GOPATH)/bin`, which is not on `PATH` by default** —
  export it before `make generate`/`make migrate`.

## Verifying a seed change

Migrate then seed against the real dev Postgres (`backend/Makefile`'s `up`/`migrate` targets,
`DB_URL` defaults to `postgres://sethu:sethu@127.0.0.1:5434/sethu`), then **run `psql -f db/seed.sql`
a second time** and confirm every statement reports the same final state with no errors — that is
the idempotency contract this file promises in its own header, not just a nice-to-have.
