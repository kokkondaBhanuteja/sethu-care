# internal/order — CLAUDE.md

## Purpose
Owns the PURCHASE concept — what the customer bought and paid for (one payment), and, as of
slice C2 (`docs/superpowers/specs/2026-08-01-appliance-store-design.md`), the appliance store's
checkout. A **service order** is still written by `booking.Create` exactly as before (one order,
one booking, one item — the P0/P1 seam `00006_orders_and_bookings.sql` describes). A **product
order** has no booking at all and is written here, by `Service.Checkout`.

## The seam this slice opened
Before C2 this package was an enum only — `orders` existed and was drift-guarded, but nothing
wrote through it (see git history for the note the architecture review left: "promote it to a
real context, or fold Status into a shared kernel and delete the package"). C2 chose the first
option. Two changes made it possible, both in `00032_product_orders.sql`:

1. **`orders.kind`** (`SERVICE` default / `PRODUCT`) — the explicit, CHECKed fact that tells a
   product order and a service order apart. Not an inference from whether a `bookings` row
   happens to reference the order: an explicit column is queryable on its own, survives a future
   world where that 1:1 booking/order invariant loosens (P3), and cannot silently be "backwards"
   the way an absence-based inference could.
2. **`payments.booking_id` became nullable.** A product order's collection has no booking to
   attach to. `internal/ledger` carries the rest of that story — see its own CLAUDE.md.

`order_items` is this package's own table: `product_model_id`, `quantity`, `unit_price_paise`/
`line_total_paise` (captured from `catalog` AT CHECKOUT, never re-read afterwards — a customer
pays what they were shown even if the list price changes an hour later), `product_unit_id`
(nullable, **stays null through all of C2** — claiming a specific serial is C3's job, at payment
capture).

## Responsibilities
- `Status` (money-side state of a purchase, distinct from `booking.State`) — unchanged from
  before this slice.
- `Kind` (SERVICE/PRODUCT) — new in C2, the enum described above.
- `Service.Checkout` — prices a cart against catalog's CURRENT sellable price and available
  stock, then writes the order and its items in one transaction. Errors: `ErrEmptyCart`,
  `ErrInvalidQuantity`, `ErrProductNotFound` (translated from
  `catalog.ErrProductModelNotFound`), `ErrInsufficientStock` (see its own doc comment for why
  this is a CHECK, not a reservation — the acknowledged checkout/payment race C3 resolves by
  failing the claim loudly and refunding, never by silently overselling).
- `Service.Get` — reads an order and its items back, unscoped (the caller — `httpapi`'s
  `OrderHandler` — is what authorizes a read to the order's own customer or an admin, the same
  split `ledger.CollectionForBooking` / `PaymentHandler.mayView` already use).

## Owns
`orders` (both kinds now write through Go — `booking.Create` for SERVICE, this package's
`Checkout` for PRODUCT) and `order_items` outright. As of slice C3
(`docs/superpowers/specs/2026-08-01-appliance-store-design.md`), two consumers also touch these
tables directly via raw `sqlcgen` rather than importing this package — the SAME "a narrow raw
query is enough, no need for `order.Service`'s domain types" precedent this file's own CLAUDE
already documents for `internal/ledger`'s `GetOrderCustomer`/`MarkOrderPaid`/`MarkOrderRefunded`:
`internal/catalog.ClaimUnits` reads/writes `order_items` (claiming units against a line) and
`internal/app`'s `order.paid` consumer reads a paid order back via THIS package's own `Get` (the
one place C3 actually does import `order.Service`, since `Order.Lines` — the priced, frozen
cart — is exactly the domain type it needs).

## Allowed Dependencies
`catalog` (a plain read against catalog's own pool — see `priceLines`'s doc for why this is
deliberately NOT inside `Checkout`'s own transaction), `money`, `storage` (+`sqlcgen`), stdlib,
`pgx`, `google/uuid`. Still a **core** — depguard's `cores-must-not-import-consumers` lists
`**/internal/order/**` explicitly, unchanged by this slice.

## Forbidden Dependencies
Any consumer (`ledger`/`notifications`/`ops`/`verification`/`reviews`/`media`/`subscription`) and
`httpapi`/`huma`/`config`. In particular: **this package does not call `ledger` to open a
payment.** Opening the collection and creating the Razorpay link happen in `httpapi.OrderHandler`
after `Checkout` returns — the same shape `PaymentHandler` already uses for a booking's
collection (payments.go), and the established exception to "one domain call per handler" (the
admin console's payment panel is the other one — see `internal/httpapi`'s own CLAUDE.md).

## Contains
- `status.go` — `Status` (PENDING/PAID/REFUNDED/CANCELLED), unchanged.
- `kind.go` — `Kind` (SERVICE/PRODUCT) with `AllKinds`/`Valid`/`ParseKind`/`String`; DB CHECK on
  `orders.kind` + drift test entry, added together in this slice's commit.
- `service.go` — `Service`, `NewService(pool, catalogService)`; `Line`/`CheckoutInput`/
  `OrderLine`/`Order`; `Checkout`/`Get`; the five errors above plus `ErrOrderNotFound`.
  `mergeLines` (unexported) sums quantities for a product model named twice in one cart — a
  client bug (or a genuine repeated add-to-cart tap) becomes one line instead of tripping
  `order_items_order_model_idx`'s `UNIQUE(order_id, product_model_id)`.

## Examples
```go
svc := order.NewService(pool, catalogService)
placed, err := svc.Checkout(ctx, order.CheckoutInput{
    CustomerID: customerID,
    Lines:      []order.Line{{ProductModelID: modelID, Quantity: 1}},
}) // ErrInsufficientStock if fewer units are available right now than asked for
status, err := order.ParseStatus(raw) // the only place a raw DB string becomes an order.Status
```

## Best Practices
- Keep `Checkout`'s catalogue read (`priceLines`) OUTSIDE its own `storage.InTx` — there is
  nothing to roll back if a later line fails to price, only prices to look up before the order
  commits to them. Putting it inside the transaction would not make the stock-then-payment race
  disappear; it would only make the transaction longer.
- A price captured in `order_items.unit_price_paise` is FROZEN at checkout. Never re-read
  `product_models.list_price_paise` for an existing order.
- `Kind` and `Status` are independent axes — do not conflate "what was bought" with "where the
  money stands".

## Common Mistakes
- Confusing `order.Status` (the money) with `booking.State` (the work) — deliberately separate,
  unchanged from before this slice.
- Reserving a unit at checkout instead of only checking availability — see
  `ErrInsufficientStock`'s doc comment for why that was rejected.
- Wiring `ledger`/`razorpay` into this package to "finish the flow" here — that belongs in
  `internal/httpapi/orders.go`, the same layer that already owns it for a booking's payment.
