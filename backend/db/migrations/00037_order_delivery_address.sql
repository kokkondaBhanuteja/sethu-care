-- Closes the appliance store's checkout gap (docs/superpowers/specs/2026-08-01-appliance-store-
-- design.md's own follow-up): checkout never captured a delivery address, so C3's fulfilment
-- consumer (internal/app's appliance.sold handler) had to fall back to the customer's DEFAULT
-- saved address — and a first-time buyer with no saved address at all got no delivery booking,
-- silently.
--
-- WHY ON `orders`, NOT `bookings`. A product order has NO booking at checkout time — the
-- delivery-and-install booking is created later, by the appliance.sold consumer, once the serial
-- is claimed (see internal/catalog's fulfilment.go doc). orders is the only row that exists at
-- checkout for a product purchase, so that is where the customer's choice has to live until a
-- booking exists to carry it onward (booking.Create copies it into bookings.address_id, same as
-- it always has for a customer-initiated booking).
--
-- NULLABLE, not NOT NULL. A SERVICE order (booking.Create's own CreateOrder) never sets this —
-- its address lives on bookings.address_id, unchanged — and every order placed before this
-- migration has none either (there may be none in production; this must not fail if there are).
--
-- NO CHECK CONSTRAINT enforcing "every PRODUCT order has one", on purpose, even though
-- internal/order.Service.Checkout — the ONLY writer of PRODUCT orders (see that package's own
-- CLAUDE.md: a service order is still written by booking.Create; this is the one and only other
-- writer) — always requires and sets a real value (order.ErrAddressRequired). Unlike
-- product_models_sellable_requires_image's trigger (a rule with several possible writers, admin
-- writes and seed scripts alike, where only the database can be the one place nothing bypasses
-- it), a DB-level CHECK here would ALSO refuse the one legitimate reason a PRODUCT order can
-- still lack this column: an order placed before this migration existed, which
-- internal/app's appliance.sold consumer must keep handling sanely (falling back to the
-- customer's default saved address) rather than erroring at the database. A single-writer
-- invariant is enforced once, at that writer — see Checkout's own doc.

-- +goose Up

ALTER TABLE orders ADD COLUMN delivery_address_id UUID REFERENCES addresses (id) ON DELETE RESTRICT;

-- +goose Down

ALTER TABLE orders DROP COLUMN IF EXISTS delivery_address_id;
