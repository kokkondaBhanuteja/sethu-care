# internal/httpapi — CLAUDE.md

## Purpose
The TRANSPORT layer. Exposes the API as typed [huma v2](https://github.com/danielgtaylor/huma) operations mounted on the same `http.ServeMux` the rest of the app uses. huma generates the OpenAPI 3.1 contract from the Go types, and the mobile client is codegen'd from that spec — so a field or endpoint that isn't declared in these types cannot be called.

## Responsibilities
- Decode a typed input → call ONE domain service method → map any error via `classify` → return a typed output. Handlers are THIN.
- Bridge JWT auth + per-operation RBAC into huma (`authMiddleware`).
- Per-IP rate limiting (`RateLimit`), and the raw Razorpay webhook (`ServeHTTP`, HMAC on raw bytes).
- Be the single registration list (`RegisterAll`) shared by the server, tests, and `cmd/genopenapi`.

## Owns
none — the transport layer never writes tables directly.

## Allowed Dependencies
Domain services (`booking`, `ledger`, `catalog`, `order`, `identity`, `ops`, `address`, `reviews`, `verification`, `gateway`, `adminaccount`, `joblink`, `push`), `auth`, `money`, `flow`, adapters it hands off to (`media`, `razorpay`, `sms`). See `register.go` `Dependencies` (now also `AdminAccounts` + `Environment` + `Push` + `Order`). `joblink` arrives through `NewHumaAPI`'s variadic `HumaOption` (`WithJobLinks`), not `Dependencies` — it is consumed by the middleware, not by a handler, and the variadic keeps the five existing call sites compiling unchanged.

## Forbidden Dependencies
- No direct DB / sqlcgen access, no `storage.InTx` — all persistence goes through a domain service.
- No business logic or status-code decisions outside `classify` (Phase 4 rule: domain owns validation + status selection).
- Domain/service packages must NOT import back into `httpapi` (holds; add explicit depguard rule per Phase 16).

## Contains
- `register.go` — `Dependencies` struct + `RegisterAll(api, deps)`: THE list of the API surface. `genopenapi` calls it with nil services (registration only reads input/output types).
- `huma.go` — `NewHumaAPI(mux, signer)`; `authMiddleware` (checks bearer scheme + `roleMetadataKey`, stashes `auth.AuthedUser` under unexported `humaUserKey`, 401/403); `toHumaError` → `classify` (≥500 logged + opaque); `bearerSecurity()`, `roleMetadata(role)`, `userFromContext`. `FieldsOptionalByDefault = true` (known wart — see Phase 11).
- **Job-link auth (`huma.go`) — read this before adding a technician route.** `authMiddleware` has a
  second credential path: a token tagged `jt_` is resolved by `joblink.Resolve` into
  `auth.AuthedUser{ID: technicianID, Role: RoleTechnician}` under the same `humaUserKey`, so
  `transitionBooking`, `signPhotoUpload`, `recordPhoto` and `listPhotos` work unchanged. Slice 1's
  technician has no app and no login — the SMS link is the entire credential.
  **Eligibility is a DEFAULT-DENY ALLOWLIST and must stay one.** A synthesized technician also
  satisfies every other route gated on `roleMetadata(RoleTechnician)`, and `/me/jobs` and
  `/me/location` carry no booking `{id}` to scope against — so scoping on `ctx.Param("id")` alone
  would be a silent no-op exactly there, letting one SMS link enumerate that technician's other
  customers and overwrite their live location. Only operations declaring `jobLinkMetadata(scope)`
  accept a job token; everything else 401s. Five opt in today (`getJobByLink`, `transitionBooking`,
  and the three photo ops). `jobLinkMetadata` merges into existing metadata — it does not replace
  `roleMetadata`. `joblink_auth_test.go` pins the refusals; add a case there when you extend the list.
- `errors.go` — `classify(err) → (status, msg)`: THE ONE domain-error→HTTP mapper (400/401/403/404/409/422/429/500); delegates to `classifyAuth` (`auth.go`) first. `badRequestError` / `forbiddenError` are transport-raised.
- `ratelimit.go` — `RateLimit(control, limit, window, next)`: per-IP fixed-window via `flow.Allow`; exempts `/health` + `/webhooks/*`; fails open; 429 + `Retry-After`. `clientIP` prefers first `X-Forwarded-For` hop.
- `razorpay_webhook.go` — `RazorpayWebhookHandler`: raw handler, verifies HMAC on raw body, records to `gateway` inbox, captures via `ledger`, excluded from OpenAPI.
- Per-resource handlers: `bookings.go`, `catalog.go`, `addresses.go`, `ops.go`, `cash.go`, `payments.go`, `photos.go`, `location.go`, `auth.go`, `profile.go`, `devices.go`, `subscription.go` — each a `NewXHandler(...).RegisterHuma(api)`.
- `products.go` (`ProductHandler`, public, no auth) — the appliance store's customer-facing read (slice C1): `GET /products` (sellable only) / `GET /products/{id}` (404s for a draft, same as absent — `catalog.GetSellableProductModel`). `cloudinaryImageURL` derives a display url from `media.Cloudinary.CloudName()` + the stored `public_id` at render time — never stored, per the design's own rule. The `*media.Cloudinary` is held (not dereferenced) in the constructor and only called inside a request handler, because `admin_test.go`'s `adminAPI` and `cmd/genopenapi` both construct every handler with a **nil** `Cloudinary`/`Catalog` (registration reads types only, never invokes a handler) — an eager `.CloudName()` call in `NewProductHandler` panics there.
- `orders.go` (`OrderHandler`) — the appliance store's cart/checkout/payment, slice C2
  (`docs/superpowers/specs/2026-08-01-appliance-store-design.md`): `POST /orders/checkout` (role
  CUSTOMER, 201) prices the caller's cart via `internal/order.Service.Checkout`, then EAGERLY
  opens the payment (`ledger.OpenProductOrderPayment`) and its Razorpay link in the same
  response — unlike a booking's collection (created lazily on first `GET
  /bookings/{id}/payment`), a product order has nothing else to wait for. **Carries an
  `Idempotency-Key`, added in C2 review** — checkout shipped without one, so a retry or a
  double-tap created a second product order with its own payment link.
  `bookings.go`'s `createBooking` is the template, followed exactly: `audit.ActionKeyID` derives
  the replay key, `audit.ReplayCustomerAction`/`RecordCustomerAction` are the durable Postgres
  half (works even with Redis absent), `flow.LockWait` only serialises truly simultaneous
  requests carrying the same key. `OrderHandler` therefore also takes `*audit.Service` and
  `*flow.Controller` now — see `NewOrderHandler`'s updated signature. `GET /orders/{id}`
  (any authenticated role, ownership enforced in `mayView`: the order's own customer or an
  admin — a technician is refused, a stranger customer is refused) reads the order back with its
  payment status. `paymentLink`/`upiLink` are a byte-for-byte mirror of `PaymentHandler`'s own
  (payments.go) — same lazy-create-and-persist-the-link rule, same UPI-intent fallback when
  Razorpay is not configured — just against `ledger.ProductPayment` instead of
  `ledger.Collection`, since a product order has no booking/technician to scope a second viewer
  against. This is the ONE handler with two service calls per operation besides the admin
  payment panel (`AdminDetailByID` + `PaymentFactsForBooking`) — opening a collection and a
  payment link is transport-level orchestration, not business logic, the same reasoning that
  already justifies `PaymentHandler.paymentLink`.
- `admin_products.go` (`AdminProductHandler`, role ADMIN, path prefix `/ops/products` — the same `ops`-prefixed convention every other admin-console operation uses, e.g. `opsListBookings`) — create/edit a product, upload images, receive stock. The image sign/record pair (`opsSignProductImageUpload`/`opsRecordProductImage`) MIRRORS `photos.go`'s technician work-photo flow exactly, with admin role metadata standing in for technician + job-link scoping; unlike photos.go it stores only the Cloudinary `public_id` (never a `secure_url`), so there is no separate "url matches this public_id" check to duplicate — `Cloudinary.VerifyUpload` alone is the complete proof. Registered as its OWN handler type (not folded into the giant `AdminHandler`) so its constructor never touches that struct's already-long parameter list; this is a NEW file, not a modification of the frozen existing `AdminHandler` shapes the rest of this file's docs warn about. `subscription.go` (`SubscriptionHandler` → `subscription.Service`) is `GET /me/subscription` only — the quiet subscription's Account-screen read (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md); no list-plans/browse endpoint exists on purpose, since the design is that ops grants it, nobody shops for it. `has_subscription: false` with every other field omitted is the well-defined empty answer for "no subscription" — the handler never turns that into a 404. `bookings.go`'s `bookingResponse` also carries `list_total_paise` alongside `quoted_total_paise`: the pre-discount price, always present (equal to the quoted total for a customer with no subscription) so the client can decide for itself whether there is a struck-through list price to show. `profile.go` (`GET /me/profile`) is the read half of `/me/availability`, which is write-only: it composes `providerops.SelfState` (availability + standing) into a response that carries the standing ENUM ONLY — never `SuspendReason`, never the ops note, both of which would tip off a technician under investigation. `auth.go`'s `setAvailability` (`POST /me/availability`) routes through `providerops.Service.SetAvailability`, NOT `identity.Service.SetAvailability` directly — the standing gate (refuse going online while BLOCKED or live-SUSPENDED, `providerops.ErrNotAvailableForDuty` → 422) is business logic that must live in a domain service, not the handler, and `identity` is a core that must not import `providerops` (a consumer, and importing it back would also be a literal Go import cycle since `providerops` already imports `identity`). `AuthHandler` therefore takes both `*identity.Service` and `*providerops.Service` now — see `NewAuthHandler`'s updated signature. `devices.go` (`DeviceHandler` → `push.Service`) is `POST /me/devices` / `DELETE /me/devices/{token}` — NOT role-gated to TECHNICIAN, since the customer app registers tokens too and every operation is scoped to the caller's own user id (register) or to a token the caller alone can know (delete, by token). `bookings.go`'s `bookingResponse` (`GET /bookings/{id}`) carries `customer_name`/`customer_phone` — added to fix a regression where the technician session route (`/jobs/:bookingId` → this endpoint) landed a technician at an address with no way to call ahead, unlike the SMS-link route it replaced (`getJobByLink`'s `jobResponse`, which always carried both). Safe to serve unconditionally (no role branching in `bookingDetailDTO`) because `booking.Service.DetailFor` already restricts this whole endpoint to a party — the customer, their assigned technician, or an admin — so there is no caller reachable here who is not already entitled to the customer's own contact details. `customer_phone` is absent, never the scrubbed `deleted:<uuid>` token, once the customer has anonymised their account (`identity.DeleteAccount`) — see `internal/booking/detail.go` and `db/queries/booking.sql`'s `GetBookingDetail`.
- `admin_*.go` — the admin console's contract (`AdminHandler`, frozen shapes; run `make openapi-check`, never regen-drift it). Phase 1 implemented: shell counters, dashboard summary/attention/activity (`ops` service), bookings list/detail (`booking.AdminList`/`AdminDetailByID` + `ledger.PaymentFactsForBooking` for the payment panel — the one deliberate two-service handler, since booking must not read the ledger), audit list (`audit.List`). Phase 2 implemented the ALERT family (`admin_alerts.go` → `alert.Service`; wire camelCase ↔ domain UPPER_SNAKE mapped here; alert ids also resolve a booking id per the phase-1 `alertId = booking id` convention; acknowledge/notes honour Idempotency-Key), the dashboard band + the now-real `criticalAlerts` shell counter (`alert.Band`/`CountOpenCritical`), the live map (`admin_map.go` → `ops.LiveMap`; zones/clusters/zeroSupplyZoneIds honestly empty, zoneId always "", viewport params accepted but unused), audit detail + admins (`audit.Get`/`ListAdmins`), AND the booking ACTIONS (`admin_booking_actions.go` → `rescue.Service`): the five `*-context` reads plus cancel/undo-cancel/undo-assign/redispatch/manual-complete/refund, all Idempotency-Key honoured. `adminActionError` builds the DECLARED error bodies (VERSION_CONFLICT 409, TOO_EARLY 409 + availableAt, EVIDENCE_INSUFFICIENT 422 + missing[], EXCEEDS_CAP 422 + fields, RATE_LIMITED 429 + resetAt) as `huma.StatusError` wrappers; every other error still goes through `classify`. The detail endpoint flips `isAdminVerified` + `verification` (48h dispute window) on a `completedByAdmin` timeline entry. Phase 2 also implemented PROVIDERS + APPLICATIONS (`admin_providers.go`/`admin_applications.go` → `providerops.Service`): roster/status derivation, suspend/block/force-offline/restore with version CAS + live-job resolution, and the application pipeline (approve provisions a technician in the same tx). Phase 2 finally implemented the AUTH family (`admin_auth.go` — login/2fa/resend/bootstrap/devices/logout/refresh/unlock over `adminaccount.Service`, bearer minted by the one `Signer` with `identity.RoleAdmin`, OTP delivered like `AuthHandler` does — SMS or dev log, NEVER a response field) and the SETTINGS family (`admin_settings.go` — profile/notifications/security/version/queued-actions/diagnostics). Remaining families (payouts, v1.1) still 501 via `notImplemented`. `adminBookingReference` derives the operator reference (#B- + first 8 id hex digits). CONTRACT QUIRK: `opsListAlerts`'s `acknowledged` is a plain bool, so omitted == explicit false; false returns the WHOLE feed and only `acknowledged=true` narrows (documented at the handler).
- **`admin_alerts.go`'s ORDER subject (slice C3).** `alert.KindFulfilmentFailed` → wire
  `fulfilmentFailed`, and `alert.SubjectOrder` → wire `order`, are the second engine's vocabulary.
  Three rules this file now keeps, each of which was a way to lie to an operator:
  (1) **`wireSubjectKindOf` is a total mapping.** The old inline `booking unless provider` default
  would have labelled an ORDER a booking. (2) **`alertSubjectReference` projects per kind** — `#B-`
  / `#P-` / `#O-` off the same eight uppercased hex digits — so a reference never names the wrong
  record type. (3) **`relatedRecord` stays null for an ORDER, deliberately.** `alert.Detail`'s
  context columns come from a bookings join on `subject_id`, which an order id matches nothing in;
  null is the honest answer, and the alert's `#O-…` reference, `description` and `trigger` are what
  identify the order instead. The description is the one place the operator is told what to DO
  ("create that booking by hand"), because there is no record to open — the admin console has no
  order detail screen, and `apps/admin`'s `alerts.links.ts` deliberately renders the reference as
  plain text rather than a dead link. Giving ORDER a real related-record card means adding an
  orders join to `internal/alert`'s `Get` and an order-status field to `relatedRecord`; the runbook
  in `docs/workflows/admin-workflow.md` covers the gap until then.
- `admin_provider_support.go` — the provider family's mutation plumbing: `providerIdempotent` (Idempotency-Key replay via `flow.Recall/Remember`; deliberately best-effort — the version CAS and terminal-decision guards are the real double-action protection) and the two designed-conflict bodies (`providerVersionConflictBody`, `providerDecidedConflictBody`) which implement `huma.StatusError` by embedding the DECLARED body structs, so the runtime 409 JSON is exactly the contract's `staleVersionError`/`applicationDecidedError` shape. Helpers are provider-prefixed so sibling operation families can add their own without name collisions.
- `admin_declared_errors.go` — `adminFailure(status, body)`: the DESIGNED failure bodies (INVALID_CREDENTIALS 401, ACCOUNT_DISABLED 403, ACCOUNT_LOCKED 423, INVALID_OTP 400, OTP_EXPIRED 410, DEVICE_LIMIT_REACHED 409, RATE_LIMITED 429) ride a `huma.StatusError` whose `MarshalJSON` emits exactly the declared shape. Undesigned errors keep flowing through `classify()`/`toHumaError`.

## Examples
```go
// A typed operation: decode typed input, one service call, classify, typed output.
func (handler *BookingHandler) create(ctx context.Context, in *CreateBookingInput) (*CreateBookingOutput, error) {
    user, _ := userFromContext(ctx)
    result, err := handler.booking.Create(ctx, user.ID, in.Body.toDomain())
    if err != nil {
        return nil, toHumaError(handler.log, err) // classify() picks the status
    }
    return &CreateBookingOutput{Body: toDTO(result)}, nil
}
// Guarding an op: declare bearer + role at the route.
huma.Register(api, huma.Operation{
    Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
}, handler.someAdminOp)
```

## Best Practices
- After ANY handler/type change run `make openapi` — the spec + client must stay in sync (CI drift-guards it).
- Add a new error mapping in `classify` ONCE; never branch on error type inside a handler.
- New endpoint → add it to `RegisterAll`, nowhere else.
- Keep auth vague: never reveal expired-vs-tampered.

## Common Mistakes
- Putting validation or DB access in a handler — it belongs in the service.
- Forgetting `bearerSecurity()`/`roleMetadata` on a protected op (then `userFromContext` returns `ok=false`).
- Adding `jobLinkMetadata` to an operation with no booking `{id}` in its path — there is then nothing to scope the grant against, and the route becomes reachable by every job link that technician holds.
- Adding a raw `net/http` handler when a typed huma op would do — raw handlers escape the OpenAPI contract (only the webhook legitimately does).
- Letting a domain error fall through to the `default` 500 branch in `classify` instead of mapping it.
