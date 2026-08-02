-- C3 review IMPORTANT 3: internal/app's appliance.sold consumer (handleApplianceSold) checks
-- booking.Service.ExistsForProductUnit before auto-creating the delivery-and-install booking —
-- but that check is check-then-act, same shape as every other idempotency guard this slice
-- shipped with, and until now nothing backed it structurally: two redeliveries of the SAME
-- appliance.sold event, processed genuinely concurrently (two outbox worker instances, the exact
-- scaling scenario 00034's LockOrderForClaim fix exists for at the claim step), could both pass
-- the check before either commits and both create a booking for the same serial.
--
-- product_unit_id is nullable — most bookings are NOT for one of our own appliances — so this is
-- a PARTIAL unique index, the same shape addresses_one_default_per_user_idx (00005) and
-- payments_booking_id_unique_idx (00032) already use for "at most one X, only where X applies".

-- +goose Up

CREATE UNIQUE INDEX bookings_product_unit_id_unique_idx
    ON bookings (product_unit_id)
    WHERE product_unit_id IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS bookings_product_unit_id_unique_idx;
