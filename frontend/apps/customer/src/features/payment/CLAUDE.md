# apps/customer/src/features/payment

Scope: Paying for a completed booking.

## Two things this screen cannot do, handled honestly

**There is no QR renderer.** The UPI intent is offered as a link, not a scannable code. An approximation
of a QR would be worse than none: a code that fails to scan reads as the payment itself being broken.

**`upi://` resolves to nothing on desktop web.** A Pay button there is a control that silently does
nothing, so the button is rendered only where `currentPlatform() !== "web"`, and desktop gets a line
saying what to do instead. The reference-copy path is therefore the **primary** affordance everywhere.

## Business logic

- **`PaymentResponse.amount` is a BARE DECIMAL STRING** ("599.00"), unlike almost every other money field
  in the contract, which is paise. It carries no currency symbol and no grouping, so it goes through
  `formatRupeeString` from `@sethu/domain`. An earlier version rendered it verbatim on the theory that it
  was already formatted — the end-to-end walkthrough showed a customer "599.00" with no unit.
- **The reference is monospaced and `select-all`.** Someone reading it into a banking app, or aloud on the
  phone, needs the characters unambiguous.
- **A failed clipboard write is swallowed.** Access can be refused (insecure context, denied permission);
  the reference is already on screen and selectable, so the customer is no worse off, and an error about a
  copy button would be noise.
- **No payment record is not an error.** A collection only exists after completion, so a customer arriving
  early is early, not broken.
