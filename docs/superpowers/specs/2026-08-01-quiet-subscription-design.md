# The quiet subscription — a member discount nobody advertises

**Status:** design approved 2026-08-01

## What this is

A subscription that gives a customer a percentage discount on every booking, **granted by ops rather than bought in the app**, and **surfaced nowhere except the Account screen**.

The target is the high-volume account: a hostel owner, a PG operator, a small landlord with fifteen units. They book constantly, they negotiate, and they are worth keeping. The subscription is the instrument your team closes that deal with.

## Why it is deliberately invisible

A publicly-promoted discount teaches **every** customer to wait for one. The headline price stops being the price, and the discount becomes the price. That is the trap this design exists to avoid.

Keeping it out of the funnel means the ordinary customer never learns it exists, the list price holds, and the discount stays a commercial lever rather than a permanent margin cut.

## The distinction that governs every UI decision

**Do not ADVERTISE it. Do HONOUR it visibly.**

- A **non-member** sees nothing, anywhere. No banner, no upsell, no "you could have saved ₹59", no locked badge, no mention in any empty state.
- A **member** sees the discounted price at checkout and their membership on the Account screen. They are paying for this; a discount they cannot see is one they cannot trust, and they will call support to ask whether it applied.

## Architecture — three constraints from the existing code

### 1. There is exactly one place a price is computed

`internal/booking/service.go:268`:

```go
// The total is computed here, in Money, never taken from the client.
lineTotal := variant.BasePricePaise.Mul(int(in.Quantity))
```

That is the only hook a discount needs, and that comment is the rule it must not break: the discount is resolved server-side from the customer's own subscription, never sent by the client.

### 2. `booking` is a core — it cannot import a subscription package

depguard's `cores-must-not-import-consumers` forbids `booking` from importing `ledger`, `ops`, `notifications` or any other consumer. A `subscription` package is no different.

So the discount arrives the way operating hours and the cancel window already do — **injected as an Option at construction**:

```go
booking.NewService(pool,
    booking.WithOperatingHours(open, close),
    booking.WithCancelWindow(window),
    booking.WithDiscountResolver(subscriptions),   // new, same shape
)
```

The resolver is an interface `booking` declares and `subscription` satisfies. `booking` depends on a function type it owns, not on a package. Absent resolver = no discount, and every existing construction site keeps compiling.

### 3. A discount is not a credit

`ledger_entries` already has `CREDIT_ISSUED` / `CREDIT_REDEEMED`, but those are **goodwill after the fact** — money we owe back.

A member must be **quoted** the lower price. Quoting full and crediting afterwards would show a number at checkout that the customer does not pay, and would inflate revenue before deflating it. The discount belongs in the quote.

## Data model

**`subscription_plans`** — name, `discount_bps`, duration in days, active flag.

A catalogue rather than free-text terms per grant. Without it, ops invents thirty-seven different discount rates and no one can report on them.

**`customer_subscriptions`** — customer, plan, `discount_bps` **snapshotted at grant time**, `starts_at`, `ends_at`, `granted_by`, note, status.

The snapshot matters: editing a plan must not silently re-cut every existing member's negotiated terms. The plan is what ops picked from; the snapshot is what the customer was promised.

**One active subscription per customer**, enforced by a partial unique index — not by application code, which forgets.

## Money rules

- **Basis points, integer.** `1000` = 10%. No floats anywhere near money, ever.
- **Rounding favours the customer**: `final = floor(list × (10000 − bps) / 10000)`. A sub-paisa remainder goes to them, not to us. It is a rounding error either way; give it away and it never becomes a complaint.
- **Clamp at zero.** `orders.total_paise` carries `CHECK (total_paise >= 0)`; a 100% plan must produce 0, never a negative.
- **`bookings` records the pre-discount list price** alongside `quoted_total_paise`. Without it you cannot reconcile revenue, and you cannot answer "why was this ₹540 and not ₹599" six months later.

## Rules that will otherwise be got wrong

**The price is fixed at booking time.** The discount is resolved once, in `Create`. If the subscription lapses while the job is still open, the customer pays what they were quoted. Re-resolving later would change a price someone already agreed to.

**Expiry is by IST date**, consistent with every other date rule in this codebase (`internal/booking/hours.go` fixes the zone deliberately). A booking created after `ends_at` gets no discount and no error — it is simply full price.

**A lapsed member is not an error state.** No warning, no nag, no "renew now". The Account screen states what is true and nothing more.

## Surfaces

| Where | Member | Non-member |
|---|---|---|
| Home / catalog | list price | list price |
| Service detail | list price | list price |
| Checkout / confirm | discounted price, with the list price struck through | list price |
| Account | plan name, discount, valid-until | **nothing** |
| Anywhere else | nothing | nothing |

Ops gets grant and revoke in the admin console, and can see who holds what.

## What this is NOT

- **Not self-serve.** No Razorpay recurring mandate, no UPI autopay, no in-app purchase. That is the single largest chunk of work this design removes, and it is removed because the commercial reality is a negotiated deal, not a checkout button.
- **Not tiered by service.** One rate, every booking. Per-service rates can come later; they are not what closes a hostel deal.
- **Not a referral, promo code or campaign engine.** Those are funnel instruments. This is the opposite of a funnel instrument by design.

## The AMC connection

`docs/ROADMAP.md:14` names AMC as a need for the segment that owns appliances we manufacture. It was dropped from the demo catalogue because `bookings` models one scheduled job and a subscription had nowhere to live.

**This is that seam.** AMC is a subscription with different terms — a recurring entitlement rather than a per-booking discount. Building this once serves both, and the plan catalogue is where AMC's terms will sit.

## Exit criteria

Ops grants a hostel owner a plan from the admin console. That customer books a service and is quoted the discounted price, with the list price shown struck through. Their Account screen shows the plan and its expiry. A customer without a subscription sees no trace of the feature anywhere in the app. Revenue reconciles: every discounted booking records what the list price was.
