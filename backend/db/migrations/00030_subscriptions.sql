-- The quiet subscription (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md).
--
-- A subscription is a percentage discount on every booking, GRANTED BY OPS — not bought in the
-- app — and surfaced nowhere except the Account screen. This migration lays the two tables that
-- back it plus the one column `booking` needs so a discounted booking can be reconciled later.
--
-- WHY TWO TABLES. `subscription_plans` is a CATALOGUE ops grants from; `customer_subscriptions`
-- is what a specific customer actually holds. Without the split, ops invents thirty-seven
-- different ad-hoc discount rates with no shared vocabulary and nothing to report on.
--
-- WHY THE SNAPSHOT. `customer_subscriptions.discount_bps` is copied from the plan AT GRANT TIME,
-- not read live from `subscription_plans` on every booking. Editing a plan's rate later (ops
-- renegotiates the standard terms) must not silently re-cut every existing member's negotiated
-- deal out from under them — the snapshot is the promise that was actually made.

-- +goose Up

CREATE TABLE subscription_plans (
    id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,

    -- Basis points, integer, 0..10000 (10000 = 100%). No floats anywhere near money — see
    -- internal/money's Discount(), the ONE place this arithmetic is sanctioned.
    discount_bps  INT NOT NULL CHECK (discount_bps >= 0 AND discount_bps <= 10000),
    -- How long a grant of this plan lasts, in days, added to grant time to produce ends_at.
    duration_days INT NOT NULL CHECK (duration_days > 0),

    -- A retired plan stays readable (existing grants still reference it and must keep resolving)
    -- but ops can no longer grant it going forward — the admin console's own concern, not
    -- enforced here.
    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customer_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    customer_id UUID NOT NULL REFERENCES users (id)              ON DELETE RESTRICT,
    plan_id     UUID NOT NULL REFERENCES subscription_plans (id) ON DELETE RESTRICT,

    -- SNAPSHOTTED from subscription_plans.discount_bps at grant time — see the file header.
    -- Same range as the plan's own column: this row must never carry a value the plan itself
    -- could not have produced.
    discount_bps INT NOT NULL CHECK (discount_bps >= 0 AND discount_bps <= 10000),

    starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ends_at   TIMESTAMPTZ NOT NULL,

    -- Who granted it. Nullable + ON DELETE SET NULL (not RESTRICT, unlike customer_id/plan_id
    -- above): an admin account leaving the company must not block deleting that account, and
    -- must not silently delete every subscription they ever granted either. NULL here reads as
    -- "granted by an admin no longer in the system", never as "not granted by anyone" — every
    -- row is written by admin.go's grant endpoint (a follow-on task), never by a customer.
    granted_by UUID REFERENCES users (id) ON DELETE SET NULL,
    note       TEXT NOT NULL DEFAULT '',

    -- ACTIVE / REVOKED. Expiry by ends_at is NOT a status transition — a lapsed plan stays
    -- ACTIVE in this column (see internal/subscription's IST-date expiry rule); only an explicit
    -- admin revoke writes REVOKED. Go constants: internal/subscription.StatusActive/StatusRevoked.
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version    BIGINT      NOT NULL DEFAULT 0
);

CREATE INDEX customer_subscriptions_customer_idx ON customer_subscriptions (customer_id);

-- ONE ACTIVE SUBSCRIPTION PER CUSTOMER — enforced here, not in application code, which forgets.
-- A partial index rather than a plain unique constraint on customer_id: a customer may
-- accumulate any number of REVOKED (or, later, lapsed-and-replaced) rows in their history: only
-- ACTIVE rows are mutually exclusive.
CREATE UNIQUE INDEX customer_subscriptions_one_active_idx
    ON customer_subscriptions (customer_id)
    WHERE status = 'ACTIVE';

COMMENT ON TABLE subscription_plans IS
  'The catalogue ops grants subscriptions from. discount_bps/duration_days are terms; grants snapshot them.';
COMMENT ON TABLE customer_subscriptions IS
  'What a customer actually holds. discount_bps is snapshotted at grant time and never re-read from the plan.';

-- The pre-discount price, alongside the existing quoted_total_paise.
--
-- quoted_total_paise (and booking_items.line_total_paise, and orders.total_paise) carry the
-- DISCOUNTED amount — what the customer actually agreed to pay and what payment collection must
-- match. list_total_paise is the ONE place the pre-discount price survives, because without it
-- revenue cannot be reconciled: "why was this booking ₹540 and not ₹599" is unanswerable six
-- months later if only the discounted number was ever written down.
--
-- NOT NULL with a same-value backfill: every booking created before this column existed had no
-- discount concept at all, so its list price and its quoted price were always the same number.
ALTER TABLE bookings ADD COLUMN list_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (list_total_paise >= 0);
UPDATE bookings SET list_total_paise = quoted_total_paise;

COMMENT ON COLUMN bookings.list_total_paise IS
  'The pre-discount price. Equal to quoted_total_paise unless a subscription discount applied at booking time (internal/booking''s WithDiscountResolver).';

-- +goose Down
ALTER TABLE bookings DROP COLUMN list_total_paise;
DROP TABLE customer_subscriptions;
DROP TABLE subscription_plans;
