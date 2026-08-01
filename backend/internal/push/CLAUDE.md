# internal/push — CLAUDE.md

## Purpose
Owns device tokens and the delivery of notifications to them. The registry is ROLE-AGNOSTIC — it
keys on the caller's user id, not a role — so both apps share it: push is the ONLY routine channel by
which a technician learns a job was dispatched to them (the assignment SMS was retired, so this half
of the package is on the critical path of the dispatch pipeline), while for a customer it is a
CONVENIENCE alongside SMS, never the only channel (see `internal/notifications`' CLAUDE.md for that
channel-selection rule).

## Responsibilities
- `Register(userID, platform, token)` — idempotent upsert keyed on the TOKEN, not on
  (user, platform): the same handset can change hands, and reinstalling mints a new token that must
  not clobber a working one on the user's other device.
- `Unregister(token)` — sign-out and stale-token cleanup.
- `NotifyUser(userID, Notification)` — fan out to every live token; a send that returns
  `ErrTokenUnregistered` DELETES the row instead of retrying. Push is the ONLY channel for this
  caller (the technician assignment consumer), so a per-device send failure surfaces as an error the
  outbox retries.
- `NotifyUserIfRegistered(userID, Notification)` — same fan-out, for a caller with a non-push
  fallback (the customer path, via `internal/app.NewCustomerPushSender` →
  `internal/notifications.PushSender`). Reports `delivered bool` instead of erroring on a per-device
  failure: `false` covers BOTH "no device registered" and "every device failed" identically, since
  the caller's response (fall back to SMS) is the same either way. Only a failure to even read
  `device_tokens` is a hard error.

## Owns
`device_tokens`. Queries in `db/queries/devicetokens.sql`.

## Allowed Dependencies
`storage/sqlcgen`, stdlib, `pgx`, `google/uuid`.

## Forbidden Dependencies
Any consumer, `httpapi`/`huma`/`config`. This is a **core** (depguard
`cores-must-not-import-consumers`). The FCM OAuth2 bearer is injected as a
`func(ctx) (string, error)` from `cmd/api/main.go` (which alone imports
`golang.org/x/oauth2/google`) precisely so this package never needs `config` or a live credential
to build or test.

## Contains
- `push.go` — `Service` (`pool`, `sender`, `log`), `NewService(pool, sender, log)`, `Notification`,
  the `Sender` interface, `ErrTokenUnregistered`, `Register`, `Unregister`, `NotifyUser`,
  `NotifyUserIfRegistered`. Both `NotifyUser` and `NotifyUserIfRegistered` share one internal
  `fanOut` helper (loops the user's device tokens, deletes on `ErrTokenUnregistered`) and only
  differ in how they interpret its result — see "Responsibilities" above.
- `platform.go` — `Platform` enum (`ios`/`android`/`web`) + `AllPlatforms`/`Valid`/`String`/
  `ParsePlatform`; DB CHECK on `device_tokens.platform` + drift test entry.
- `fcm.go` — `FCMSender`/`NewFCMSender(projectID, accessToken)`: the FCM HTTP v1 sender. One
  transport for both platforms — the Apple Push key is uploaded to Firebase rather than used
  directly. Sets `android.collapse_key`/`apns-collapse-id` to the booking id, so an outbox
  redelivery replaces the still-pending banner instead of stacking a second one — this is what lets
  the `booking.assigned` consumer skip a first-delivery guard row. Maps FCM's 404 UNREGISTERED and
  403 SenderIdMismatch to `ErrTokenUnregistered`; every other non-200 is a plain error. The token is
  NEVER put in an error string.
- `noop.go` — `NoopSender`, which DROPS rather than errors. An unconfigured transport must not fail
  the outbox consumer and wedge dispatch behind infinite retries.

## Responsibilities (updated)
- `NotifyUser(userID, Notification)` — reads every live device token for the user
  (`ListDeviceTokensForUser`) and fans the notification out to each. Three rules, each learned from
  how push actually fails: (1) a send that returns `ErrTokenUnregistered` DELETES the row instead of
  retrying — the device is gone and retrying fails on every redelivery forever; (2) one device
  failing does NOT stop the loop — a flaky tablet must not cost the phone its notification; (3) zero
  devices is SUCCESS, not an error — it means the technician has not granted permission, which is
  what the app's permission gate exists to prevent, and wedging the consumer helps nobody. A
  same-loop failure surfaces AFTER every device has been tried (`lastErr`), so the outbox retries the
  delivery as a whole rather than stopping at the first flaky device.

## Best Practices
- A stale token is not an error. `Unregistered` from the provider means delete, not retry.
- One failed device must not stop the others — `NotifyUser` continues the loop.
- Never log a token: it is a bearer credential for a device, same rule as the job link. This
  includes the FCM error path — `fcm.go` never puts the token in an error string, only the HTTP
  status code.

## Common Mistakes
- Keying registration on (user, platform), which silently unregisters a second device.
- Returning an error from an unconfigured sender, which turns "push is not set up yet" into a
  stuck outbox.
- Returning `NotifyUser`'s loop error early instead of after the loop — that would silence every
  device after the first failure.
- Building the Google OAuth2 credential lookup inside this package instead of injecting it — it
  would pull `config` (or a live credential requirement) into a core.

## Status
Fully implemented: `Register`/`Unregister` + the HTTP surface (`POST /me/devices`,
`DELETE /me/devices/{token}`), `NotifyUser`, `NotifyUserIfRegistered`, and `fcm.go`. `NotifyUser` is
wired as the `booking.assigned` outbox consumer in `internal/app` (see that package's CLAUDE.md) —
push is the ONLY routine channel by which a technician learns a job exists. `NotifyUserIfRegistered`
is wired (via `internal/app.NewCustomerPushSender`, an adapter to
`internal/notifications.PushSender`) into the customer's `Notify` channel-selection rule — push
there is a convenience alongside SMS, never the only channel. `cmd/api/main.go` falls back to
`NoopSender` and logs loudly when `SETHU_FCM_PROJECT_ID` is unset, so an environment with no FCM
credentials still boots and dispatches; the technician then gets nothing (a documented, accepted
gap). The customer path is guarded differently: `main.go` only passes `WithPushSender` to
`notifications.NewService` when FCM is actually configured. **This guard is load-bearing, not
cosmetic** — `NoopSender.Send` returns `nil` (success) on every call, so if it were wired
unconditionally, a customer with a registered device would make `NotifyUserIfRegistered` report
`delivered=true` for a notification that was actually just dropped, and `Notify` would skip the SMS
fallback that exists precisely for this situation. Omitting the option when unconfigured keeps
`Notify` on its plain always-SMS path instead, which is safe.
