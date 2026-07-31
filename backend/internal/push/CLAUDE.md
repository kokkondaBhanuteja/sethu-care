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
`cores-must-not-import-consumers`).

## Contains
- `push.go` — `Service`, `Notification`, the `Sender` interface, `ErrTokenUnregistered`.
- `platform.go` — `Platform` enum (`ios`/`android`/`web`) + `AllPlatforms`/`Valid`/`String`/
  `ParsePlatform`; DB CHECK on `device_tokens.platform` + drift test entry.
- `fcm.go` — the FCM HTTP v1 sender.
- `noop.go` — `NoopSender`, which DROPS rather than errors. An unconfigured transport must not fail
  the outbox consumer and wedge dispatch behind infinite retries.

## Best Practices
- A stale token is not an error. `Unregistered` from the provider means delete, not retry.
- One failed device must not stop the others — `NotifyUser` continues the loop.
- Never log a token: it is a bearer credential for a device, same rule as the job link.

## Common Mistakes
- Keying registration on (user, platform), which silently unregisters a second device.
- Returning an error from an unconfigured sender, which turns "push is not set up yet" into a
  stuck outbox.

## Status
`Register`/`Unregister` and the HTTP surface (`POST /me/devices`, `DELETE /me/devices/{token}`)
shipped in the device-registry task. `NotifyUser` and `fcm.go` are NOT implemented yet — they land
with the outbox sender task, which also gives `ListDeviceTokensForUser` (already generated in
`sqlcgen`) its first caller.
