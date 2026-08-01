# The appliance store — commerce, delivery and warranty

**Status:** design approved 2026-08-01 · pulls forward `ROADMAP.md` P3

## What this is

SETHU-CARE manufactures appliances and services them. Today the app sells only services. This adds the store: a customer browses appliances, buys one, and it is delivered and installed by the same technicians who service it.

`ROADMAP.md:27` states the bet plainly: **"service is the moat, commerce is the existing business."** This is the commerce half arriving.

## What already exists — and it is more than expected

**`product_models`** — brand, model, category, `warranty_months`, unique on (brand, model). The catalogue of appliances we know about.

**`product_units`** — a physical appliance with a serial number: `serial_number UNIQUE`, `owner_user_id`, `sold_at`, `warranty_expires_at`, with a CHECK that a sold unit has an owner and an unsold one does not.

**This is already an inventory model, and a better one than a stock counter.** Available stock is the set of units with `sold_at IS NULL`. Selling *claims* a specific serial. Overselling is impossible by construction, not by a decrement that can race.

The schema comment already states the rule that matters:

> Denormalised from `sold_at` + `warranty_months` at the point of sale, deliberately. Recomputing it later would silently change a customer's warranty when someone edits the product model — the entitlement is a fact about the SALE, not about the model.

**`media.Cloudinary`** — `Sign(params)`, `VerifyUpload(publicID, version, signature)`. Generic; the scoping lives in the handler, so an admin product upload reuses it unchanged.

**`razorpay`** — `CreatePaymentLink(amountPaise, reference, description)` and `VerifyWebhook(body, signature)`. Payment is a hosted link plus a webhook, not an in-app SDK.

**`bookings.product_unit_id`** already exists, "set when servicing OUR appliance" — the warranty chain is pre-wired.

## What does NOT exist, and is the real work

`product_models` has **no price, no images, no description**. `orders` are created *inside* `booking.Create` and are one-order-one-booking — `ROADMAP.md` flags that order creation "moves out in P3". `pending_payments` is booking-shaped, and **a product order has no booking**.

That seam is the hard part. Everything else is assembly.

---

## Slices

This ships in four, in order. Each is independently useful and independently reviewable.

### C1 — Catalogue, images, and browsing

Sellable fields on `product_models`: `list_price_paise`, `is_sellable`, `description`. A model we service but do not sell simply has `is_sellable = false` — the same table serves both, because it is the same appliance.

**`product_images`** — a new table (`product_model_id`, Cloudinary `public_id`, `sort_order`). Not a single URL column: an appliance needs several angles, and a customer who cannot see the back of a washing machine does not buy it.

Admin gets product create/edit and image upload, signed the same way technician work photos are. Customer gets browse and detail — **no buy button yet**. Stock shows as available or not, derived from unsold units.

### C2 — Cart, checkout, payment

**`order_items`** — `order_id`, `product_model_id`, quantity, `unit_price_paise`, `line_total_paise`. `product_unit_id` stays null until payment claims a serial (C3).

**Orders split into two kinds.** A service order is created by `booking.Create` as today. A product order is created by checkout and has no booking. They do not mix: buying an appliance and booking a repair in one basket is a complication with no customer asking for it.

Payment is a Razorpay hosted link against the order, with the webhook marking it PAID. `pending_payments` must stop assuming a booking — that is the seam opening.

### C3 — Fulfilment: the serial, the warranty, the install

On payment confirmed, in one transaction:

1. **Claim** `quantity` unsold `product_units` of that model. If stock ran out between checkout and payment, this fails loudly and the payment is refunded — it must never sell a unit twice.
2. Stamp `owner_user_id`, `sold_at`, and `warranty_expires_at` from the model's `warranty_months` **at that moment**.
3. Emit **`appliance.sold`** (`ROADMAP.md:310` already names this event).
4. Auto-create the delivery-and-installation booking. `ROADMAP.md:147` is explicit: **product delivery + installation is `MANUAL` assignment** — an admin sees the order and assigns. It is not auto-dispatched, because a delivery needs a vehicle and two people, which the dispatcher knows nothing about.

The strategic payoff lands here: the customer now owns a serial-numbered appliance with a warranty, and `bookings.product_unit_id` means a future repair on it is recognised as under warranty and priced at zero.

### C4 — Returns and refunds

Order status already has `REFUNDED`. A returned unit is released back to stock — `sold_at` and `owner_user_id` cleared, warranty voided — and the ledger records the reversal. This is last because it is the least frequent and the most damaging to get wrong in a hurry.

---

## Decisions that will otherwise be got wrong

**The subscription discount does NOT apply to products.** `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md` grants a percentage off **bookings**. Appliance margin is nothing like service margin, and a 20% Landlord Partner discount on a ₹40,000 appliance is not a discount anyone intended to offer. Products price at list until someone decides otherwise, deliberately.

**Prices are recorded on the order line, not read live.** `order_items.unit_price_paise` is captured at checkout. A customer pays what they were shown, even if the catalogue price changes an hour later.

**Money stays integer paise throughout**, and formatting goes through `@sethu/domain`. `paiseToRupeeString` is the SEND format — this project has already shipped that bug once and fixed it across four screens.

**Images are Cloudinary `public_id`s, not URLs.** URLs are derived at render time from the cloud name. Storing a full URL bakes in a transformation and an account, and both change.

**A product with no image does not ship.** Blank cards read as broken. The admin form requires at least one image before a product can be marked sellable.

## What this is NOT

- **Not a marketplace.** First-party stock only — these are appliances we make or carry.
- **Not one basket for services and products.** Separate flows, separate orders.
- **Not scheduled delivery slots in C3.** Ops assigns manually; slot selection is a later refinement, not a launch requirement.
- **Not spare parts.** `ROADMAP.md:578` lists basic spare-parts tracking under P3; it is a different catalogue with different economics and is deliberately out.

## Exit criteria

An admin adds a washing machine with four photos, a price and a warranty, and receives ten serial-numbered units into stock. A customer browses the store, sees it in stock, buys one, and pays through a Razorpay link. On confirmation the unit is claimed, warranty is stamped, and a delivery-and-install booking appears in the admin queue for manual assignment. Six months later that customer books a repair on that serial and is quoted zero, because it is under warranty.
