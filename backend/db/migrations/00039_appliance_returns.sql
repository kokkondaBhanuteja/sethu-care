-- The appliance store, slice C4: returns and refunds.
-- docs/superpowers/specs/2026-08-03-appliance-returns-design.md.
--
-- THE SENTENCE THIS MIGRATION REFUSES TO IMPLEMENT. The older appliance-store design
-- (2026-08-01) said a returned unit is "released back to stock — sold_at and owner_user_id
-- cleared, warranty voided". Taken literally that is not merely optimistic about condition, it
-- is an outage:
--
--   * order_item_units_unit_unique UNIQUE (product_unit_id) (00034) means a serial that has ever
--     been sold can never be linked to a SECOND order line. Releasing it makes it claimable but
--     not linkable.
--   * ClaimUnsoldProductUnits orders by created_at over the partial index on sold_at IS NULL
--     (00036), so a released unit — one of the OLDEST rows in the table — is claimed BEFORE every
--     carton in the warehouse. That is the default path, not an edge case.
--   * internal/catalog/fulfilment.go wraps an InsertOrderItemUnit failure as a generic error, not
--     ErrOutOfStock, so the claim rolls back down a path that never reaches
--     internal/ledger.RecordOutOfStockRefund.
--
-- Net effect of the released-unit design: one return poisons that model indefinitely — the next
-- buyer has their payment captured and their claim fail, with no refund path. So C4 takes the
-- REVERSIBLE direction instead: a returned unit stays sold and simply acquires a returned_at
-- fact. It drops out of the claim pool for free (the claim query already filters sold_at IS NULL),
-- the sale record survives as evidence, and neither uniqueness constraint has to be loosened.

-- +goose Up

-- Per ORDER, not per unit. A partial-line return immediately requires a partial refund, and
-- partial refunds are excluded by decision (design §6: full refunds only, because no restocking
-- or proration policy has ever been set, let alone disclosed at checkout). In practice one
-- product order is one appliance.
--
-- refund_amount_paise is CAPTURED here rather than read live off orders.total_paise at payout
-- time, for the same reason order_items.unit_price_paise is captured at checkout: the number the
-- customer was promised must not move afterwards, whatever else changes.
--
-- NO RETURN-WINDOW CHECK, deliberately (design §8). The 7-day window is a WARNING in the admin
-- UI and a recorded reason_code, not a constraint: a manufacturer servicing its own product will
-- always make exceptions, and refusing at the database only teaches ops to lie in the reason
-- field. That is the opposite of what a reason code is for.
CREATE TABLE order_returns (
    id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,

    -- Both vocabularies are TEXT + CHECK + Go constants in internal/returns/enums.go, pinned to
    -- these CHECKs by internal/schema/drift_test.go — the repo's standing enum policy.
    status TEXT NOT NULL CHECK (status IN
        ('REQUESTED', 'APPROVED', 'COLLECTED', 'REFUNDED', 'REJECTED', 'CANCELLED')),
    reason_code TEXT NOT NULL CHECK (reason_code IN
        ('DAMAGED_IN_TRANSIT', 'WRONG_ITEM', 'DEFECTIVE', 'CHANGED_MIND', 'NOT_AS_DESCRIBED')),

    notes TEXT NOT NULL DEFAULT '',

    refund_amount_paise BIGINT NOT NULL CHECK (refund_amount_paise > 0),

    -- opened_by_user_id is NOT NULL because there is no customer-initiated return (design §1:
    -- ops-only, per ROADMAP.md:584). Somebody in ops always opened this row, and recording who
    -- is not optional. decided_by_user_id IS nullable: the APPROVED -> COLLECTED step is
    -- performed by THE SYSTEM (the pickup booking's completion), with no operator to name.
    opened_by_user_id  UUID NOT NULL REFERENCES users (id),
    decided_by_user_id UUID          REFERENCES users (id),

    -- The collection visit, once C4's later slice creates it. It deliberately does NOT carry
    -- product_unit_id: bookings_product_unit_id_unique_idx (00035) permits exactly one booking
    -- per unit and the DELIVERY booking already holds it, so a pickup booking keyed to the same
    -- serial could never be inserted. Zero pricing comes from the seeded appliance-pickup variant
    -- instead, which is why C4 does not have to touch that index.
    pickup_booking_id UUID REFERENCES bookings (id),

    -- NO AUTOMATED RAZORPAY REFUND (design §4). internal/razorpay exposes CreatePaymentLink and
    -- VerifyWebhook only — there is no refund call and no refund webhook consumer — so writing
    -- "REFUNDED" on an API acknowledgement would be asserting money moved on the strength of a
    -- 200, exactly the mistake internal/ledger.CaptureUPIPayment refuses on the way in ("we do
    -- NOT book REVENUE here — the money is not ours until it lands"). These two columns record
    -- the refund an OPERATOR performed in the Razorpay dashboard: evidence, not an assertion.
    refund_provider_reference TEXT NOT NULL DEFAULT '',
    refund_paid_at            TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version    INTEGER     NOT NULL DEFAULT 1,

    -- "Paid" without the provider's refund id is an unfalsifiable claim that money left the
    -- company account. The pair moves together or not at all.
    CONSTRAINT order_returns_paid_refunds_carry_evidence
        CHECK (refund_paid_at IS NULL OR refund_provider_reference <> '')
);

-- At most one LIVE return per order. REJECTED and CANCELLED are terminal dead ends, so they drop
-- out of the index and ops can open a fresh return after a mistaken rejection — but a second
-- return can never be opened alongside one that is still moving, which is what would let one
-- order be refunded twice.
CREATE UNIQUE INDEX order_returns_one_open_per_order
    ON order_returns (order_id) WHERE status NOT IN ('REJECTED', 'CANCELLED');

-- One Razorpay refund id can close exactly one return. Pasting the same id onto a second return
-- is the ops-side typo that would otherwise record two refunds against one movement of money;
-- partial (<> '') because the empty default is the normal state of every return that has not been
-- paid out yet.
CREATE UNIQUE INDEX order_returns_provider_refund_idx
    ON order_returns (refund_provider_reference) WHERE refund_provider_reference <> '';

CREATE INDEX order_returns_order_idx ON order_returns (order_id);

-- ---- the unit comes back, but does NOT go back on the shelf --------------------------------
--
-- A FACT, not a judgement. No `condition` enum: NEW/OPEN_BOX/REFURBISHED needs open-box pricing
-- nobody has set, and every value but NEW would be unreachable. returned_at is a fact.
--
-- sold_at, owner_user_id and warranty_expires_at are LEFT INTACT, deliberately (design §2, §3).
-- The sale genuinely happened; nulling those columns destroys the evidence that it did, and
-- warranty_expires_at is documented in 00005 as "a fact about the SALE", not an entitlement flag.
-- The entitlement is extinguished by ADDING a fact, and is resolved as
-- `warranty_expires_at > now() AND returned_at IS NULL AND owner_user_id = <the claimant>`.
--
-- THE ACCEPTED COST, recorded honestly: every return becomes dead inventory, and
-- serial_number UNIQUE means ops cannot re-receive the appliance under a new serial. If the
-- first real returns skew towards never-delivered or unopened WRONG_ITEM, an explicit admin
-- restock action earns its place — and should then be designed together with a
-- product_unit_sales table, not bolted onto product_units.
ALTER TABLE product_units ADD COLUMN returned_at TIMESTAMPTZ;

-- A unit that was never sold cannot come back. Without this, a bug that stamped returned_at on
-- warehouse stock would silently make it invisible to nothing at all (the claim query filters on
-- sold_at, not returned_at) while reading, to every human and every report, as a return.
ALTER TABLE product_units ADD CONSTRAINT product_units_returned_units_were_sold
    CHECK (returned_at IS NULL OR sold_at IS NOT NULL);

-- ---- ledger idempotency, keyed to the RETURN --------------------------------------------------
--
-- THE DEFECT IN THE OBVIOUS IMPLEMENTATION. internal/ledger's CreditExistsForOrder is
-- `WHERE order_id = $1 AND kind = 'CREDIT_ISSUED'` — ORDER-grained, and already doing double duty
-- for IssueFailureCredit and RecordOutOfStockRefund. Reusing it here would SILENTLY SKIP the
-- return credit on any order that already carries a goodwill or out-of-stock credit. That bites
-- at one return per order, not at some exotic concurrency.
--
-- This is 00033's lesson (make the guarantee structural, not check-then-act) applied at the right
-- GRAIN. No new EntryKind: EntryCreditIssued's own doc already says "we owe the customer (a
-- refund, or an apology…)", and a new value costs a Go constant, a DB CHECK, a drift-test entry
-- and three `exhaustive` switches for a distinction `return_id IS NOT NULL` already carries.
--
-- Known consequence to watch: CreditPositionForOrder sums ALL CREDIT_ISSUED rows, so an order
-- carrying both a goodwill credit and a return credit shows the sum as "already refunded" on the
-- admin refund screen. If that number starts lying in practice, a separate EntryKind is the
-- honest fix — not a filter bolted onto that one query.
ALTER TABLE ledger_entries ADD COLUMN return_id UUID REFERENCES order_returns (id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX ledger_entries_one_credit_per_return_idx
    ON ledger_entries (return_id) WHERE kind = 'CREDIT_ISSUED' AND return_id IS NOT NULL;

-- +goose Down

DROP INDEX IF EXISTS ledger_entries_one_credit_per_return_idx;
ALTER TABLE ledger_entries DROP COLUMN IF EXISTS return_id;

ALTER TABLE product_units DROP CONSTRAINT IF EXISTS product_units_returned_units_were_sold;
ALTER TABLE product_units DROP COLUMN IF EXISTS returned_at;

DROP TABLE IF EXISTS order_returns;
