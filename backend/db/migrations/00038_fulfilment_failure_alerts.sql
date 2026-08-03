-- The appliance store's fulfilment failure now pages ops instead of only logging it. A PAID
-- order with no delivery-and-install booking is money already moved with nothing scheduled to
-- deliver it — exactly the shape internal/alert's engine exists for (see that package's own
-- header: "acknowledgement must survive restarts, replays and two admins racing").
--
-- Widens the two vocabularies internal/app's handleApplianceSold needs:
--   * a Kind for the failure itself (FULFILMENT_FAILED) — nothing existing fit: this is not a
--     booking escalation, an application, a rating, or a payment failure.
--   * subject_kind ORDER — there is no booking to point the alert at yet; that is precisely the
--     failure. The order is the one row that exists and that ops can act on (create the delivery
--     booking by hand, per internal/app's own doc).
-- Both are TEXT + CHECK, pinned to internal/alert's Go constants by
-- internal/schema/drift_test.go, same as every other alert vocabulary value.

-- +goose Up

ALTER TABLE alerts DROP CONSTRAINT alerts_kind_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_kind_check CHECK (kind IN (
    'BOOKING_ESCALATED', 'ASSIGNMENT_FAILED', 'SLA_AT_RISK', 'SLA_BREACHED',
    'NEW_APPLICATION', 'PROVIDER_AUTO_SUSPENDED', 'LOW_RATING', 'PAYMENT_FAILED',
    'DAILY_SUMMARY', 'FULFILMENT_FAILED'));

ALTER TABLE alerts DROP CONSTRAINT alerts_subject_kind_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_subject_kind_check
    CHECK (subject_kind IN ('BOOKING', 'PROVIDER', 'ORDER'));

-- +goose Down

ALTER TABLE alerts DROP CONSTRAINT alerts_subject_kind_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_subject_kind_check CHECK (subject_kind IN ('BOOKING', 'PROVIDER'));

ALTER TABLE alerts DROP CONSTRAINT alerts_kind_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_kind_check CHECK (kind IN (
    'BOOKING_ESCALATED', 'ASSIGNMENT_FAILED', 'SLA_AT_RISK', 'SLA_BREACHED',
    'NEW_APPLICATION', 'PROVIDER_AUTO_SUSPENDED', 'LOW_RATING', 'PAYMENT_FAILED',
    'DAILY_SUMMARY'));
