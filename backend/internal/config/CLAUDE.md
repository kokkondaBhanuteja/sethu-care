# internal/config — CLAUDE.md

## Purpose
Loads and validates every environment-driven setting once, at startup, so the rest of the program receives a typed, checked `Config` value instead of reaching into `os.Getenv` from scattered places.

## Responsibilities
- Read env vars, apply defaults, parse-validate, and return one `Config`.
- Keep secrets defaulting to empty (empty ⇒ that feature is degraded/off), except a friendly dev JWT secret that flags `UsingDevJWTSecret` so the caller can warn.

## Owns
none.

## Allowed Dependencies
stdlib (`os`, `strconv`, `time`, `fmt`) only. (godotenv is loaded in `cmd/api`, not here.)

## Forbidden Dependencies
- **Anything internal.** It is a leaf, passed around as values; nothing internal imports it except `cmd/api`. Domain services must NOT import `config` (Phase 4 forbidden rule).

## Contains
- `Config` struct — `DatabaseURL`, `Environment` (`APP_ENV`, default "development"; served by `/admin/version`), `RedisURL`, `ListenAddr`, `JWTSecret`, `JWTTTL`, `UsingDevJWTSecret`, `DevEchoOTP`, `FailedBookingCreditPaise`, UPI (`UPIVirtualAddress`, `UPIPayeeName`), Cloudinary (`CloudinaryCloudName/APIKey/APISecret`), demo login (`DemoPhone`, `DemoOTP`), MSG91 (`MSG91AuthKey/SenderID/TemplateID`), Razorpay (`RazorpayKeyID/KeySecret/WebhookSecret`).
- Slice-1 additions: `CancelWindow` (`SETHU_CANCEL_WINDOW`, 1m), `OperatingOpenMinute`/`OperatingCloseMinute` (`SETHU_HOURS_*_MINUTE`, both 0 = always open), `Dispatch*` (`SETHU_DISPATCH_*`), `JobLink*` (`SETHU_JOB_LINK_*`, now an ops break-glass rather than the routine assignment path). NOTE the deliberate duplication: the cancel-window default is the literal `time.Minute` here and `booking.DefaultCancelWindow` there, because this package is a stdlib-only leaf and must not import `booking` to borrow it. Keep the two in step.
- `FCMProjectID` (`SETHU_FCM_PROJECT_ID`) — the Firebase project the assignment push goes through. EMPTY DISABLES PUSH: `cmd/api/main.go` falls back to `push.NoopSender` and logs a loud warning, so every environment without FCM credentials still boots and dispatches — it just notifies no technician. The OAuth2 bearer itself is never configured here; `cmd/api/main.go` mints it via `golang.org/x/oauth2/google` and injects it into `push.NewFCMSender` as a plain function, so `internal/push` never needs to import a credentials library.
- `boolEnv` — a flag defaulting to TRUE. The `os.Getenv(x) == "true"` idiom used elsewhere cannot express that, and for the dispatch worker an unset variable silently meaning "off" means bookings quietly never get assigned.
- `Load() (Config, error)` — the ONLY error is a value that is present but malformed (e.g. an unparseable duration); a MISSING var falls back to a hardcoded default (boot never fails on a missing key). `defaultDevJWTSecret` when `JWT_SECRET` unset (long enough to satisfy the signer, flags `UsingDevJWTSecret`).
- Helpers: `stringEnv`, `intEnv`, `durationEnv` (accepts a Go duration "24h" or a plain number of seconds).

## Examples
```go
cfg, err := config.Load()
if err != nil { log.Fatal(err) }
if cfg.UsingDevJWTSecret { log.Warn("using insecure dev JWT secret") }
signer, _ := auth.NewSigner(cfg.JWTSecret, cfg.JWTTTL)
```

## Best Practices
- Read config once in `cmd/api` and inject the values downstream — never call `os.Getenv` inside a domain service.
- Keep `os.Getenv` — do NOT add a config framework (viper etc.); over-engineering at this size.
- Empty secret = feature off is the intended convention; a call site reads emptiness as "disabled".

## Common Mistakes
- Importing `config` from a domain package (forbidden — pass the value in instead).
- Expecting boot to fail on a missing secret — today it silently defaults/degrades (review recommends `APP_ENV` fail-fast on prod secrets — Phase 10, not yet implemented).
- Adding an inline magic number in a service instead of threading a tunable through `Config`.
