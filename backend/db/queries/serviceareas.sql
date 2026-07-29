-- name: LookupServiceArea :one
-- Answers "may we take a booking here?" and "what do we call this place?" in one round trip.
--
-- The first disjunct is the unconfigured case: with no active rows at all the table is not yet
-- seeded, and an unseeded table serves everywhere rather than refusing every booking (see
-- 00025_service_areas.sql). Once any active row exists the table is authoritative and an unlisted
-- pincode is refused.
--
-- city is '' when the pincode is unlisted — including in the unconfigured case, where we accept
-- the booking without claiming to know the area's canonical name.
--
-- Every reference is table-qualified through an alias: an unqualified `pincode = @pincode` reads
-- as the column on both sides and Postgres rejects it as ambiguous.
SELECT
  (
    NOT EXISTS (SELECT 1 FROM service_areas active WHERE active.is_active)
    OR EXISTS (
      SELECT 1 FROM service_areas listed
       WHERE listed.pincode = @pincode AND listed.is_active
    )
  )::bool AS serviceable,
  COALESCE(
    (SELECT named.city FROM service_areas named WHERE named.pincode = @pincode AND named.is_active),
    ''
  )::text AS city;

-- name: IsAddressServiceable :one
-- The booking-time gate, keyed by address rather than pincode so booking.Create can ask inside
-- the transaction it already holds, without a separate read of the address.
--
-- Returns no row when the address does not exist; the caller maps that to its own
-- address-not-found error rather than reporting the area as unserviceable, which would tell a
-- customer their neighbourhood is uncovered when the real fault is a bad id.
SELECT
  (
    NOT EXISTS (SELECT 1 FROM service_areas active WHERE active.is_active)
    OR EXISTS (
      SELECT 1 FROM service_areas listed
       WHERE listed.pincode = addr.pincode AND listed.is_active
    )
  )::bool AS serviceable
FROM addresses addr
WHERE addr.id = @address_id;

-- name: ListServiceAreas :many
-- The configured roster, for ops. Inactive rows included — an operator needs to see what is
-- paused, not just what is live.
SELECT area.pincode, area.city, area.is_active, area.created_at
  FROM service_areas area
 ORDER BY area.city, area.pincode;
