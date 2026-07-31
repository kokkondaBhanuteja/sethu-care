# internal/push — CLAUDE.md

## Purpose
Owns device tokens and the delivery of notifications to them. Push is the ONLY routine channel by
which a technician learns a job was dispatched to them — the assignment SMS was retired — so this
package is on the critical path of the dispatch pipeline.

## Responsibilities
- `Register(userID, platform, token)` — idempotent upsert keyed on the TOKEN, not on
  (user, platform): the same handset can change hands, and reinstalling mints a new token that must
  not clobber a working one on the user's other device.
- `Unregister(token)` — sign-out and stale-token cleanup.
- `NotifyUser(userID, Notification)` — fan out to every live token; a send that returns
  `ErrTokenUnregistered` DELETES the row instead of retrying.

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
  the `Sender` interface, `ErrTokenUnregistered`, `Register`, `Unregister`, `NotifyUser`.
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
`DELETE /me/devices/{token}`), `NotifyUser`, and `fcm.go`. `NotifyUser` is wired as the
`booking.assigned` outbox consumer in `internal/app` (see that package's CLAUDE.md) — push is now
the ONLY routine channel by which a technician learns a job exists. `cmd/api/main.go` falls back to
`NoopSender` and logs loudly when `SETHU_FCM_PROJECT_ID` is unset, so an environment with no FCM
credentials still boots and dispatches; it simply notifies nobody.
