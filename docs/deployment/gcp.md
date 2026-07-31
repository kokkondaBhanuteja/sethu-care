# Deploying SETHU-CARE to GCP

This is the runnable configuration for `docs/superpowers/specs/2026-07-31-provider-app-slice-2-design.md`
§9 (**"Deployment"**) — read that section first if you want the reasoning (why GCP over AWS, why not
"entirely Firebase", why the dispatch worker needs its own service). This document is the checklist and
the exact commands; it does not re-derive the reasoning.

**One project, one region: `asia-south1` (Mumbai).** Firebase Hosting for the three SPAs and the landing
page, Cloud Run for the Go API (deployed twice — see "The two-service split" below), Cloud SQL for
PostgreSQL with PostGIS, FCM for push. Budget roughly **$55–80/month** before traffic — Cloud SQL is the
bulk of it, plus the two pinned Cloud Run instances (`min-instances=1` on each — see below). Hosting and
FCM are effectively free at this scale. **Verify against current GCP/Firebase pricing before committing
budget** — this figure is the spec's estimate, not a quote.

Nothing here touches `backend/` — there is no `Dockerfile` in this repo yet, so one is given below as
something to add in a separate change; this document only describes the deploy, it does not ship the
file.

---

## 0. Prerequisites

- A GCP project with billing enabled. `gcloud` CLI installed and authenticated (`gcloud auth login`),
  default project set: `gcloud config set project <PROJECT_ID>`.
- The Firebase CLI: `npm install -g firebase-tools`, then `firebase login`.
- **Link Firebase to the same GCP project** (Firebase Hosting/FCM and Cloud Run/Cloud SQL must be the
  same project — that is the whole point of the "one cloud" decision in §9): in the
  [Firebase console](https://console.firebase.google.com), "Add project" → "Add Firebase to an existing
  Google Cloud project" → select `<PROJECT_ID>`.
- Enable the APIs this deployment needs:

  ```bash
  gcloud services enable \
    run.googleapis.com \
    sqladmin.googleapis.com \
    artifactregistry.googleapis.com \
    cloudbuild.googleapis.com \
    fcm.googleapis.com \
    firebase.googleapis.com
  ```

- Pick real domains before starting — this document uses these as examples; substitute your own
  everywhere they appear:

  | Placeholder | Suggested value | Serves |
  | --- | --- | --- |
  | `api.sethucare.in` | Cloud Run domain mapping | The Go API |
  | `sethucare.in` (apex) | Firebase Hosting | The landing page |
  | `app.sethucare.in` | Firebase Hosting | Customer app |
  | `partner.sethucare.in` | Firebase Hosting | Provider app |
  | `ops.sethucare.in` | Firebase Hosting | Admin console |

  **`SETHU_JOB_LINK_BASE_URL` (§5) must match wherever the provider app actually serves `/j/:token` —
  today that is `partner.sethucare.in`, not the apex domain its current default (`https://sethucare.in`,
  a slice-1 leftover from when the provider app WAS the apex) implies.** Set it explicitly.

---

## 1. Cloud SQL for PostgreSQL, with PostGIS

```bash
gcloud sql instances create sethu-db \
  --database-version=POSTGRES_16 \
  --region=asia-south1 \
  --tier=db-custom-1-3840 \
  --storage-size=10GB \
  --storage-auto-increase \
  --availability-type=zonal

gcloud sql databases create sethu --instance=sethu-db

gcloud sql users create sethu \
  --instance=sethu-db \
  --password="$(openssl rand -base64 24)"   # save this — it does not print again
```

- `db-custom-1-3840` (1 vCPU, 3.75 GB) is a reasonable floor for this workload; it is most of the
  $55–80/month estimate. Drop to a shared-core tier (`db-f1-micro`/`db-g1-small`) only for a throwaway
  staging environment — they are not covered by the standard SLA.
- **PostGIS needs no manual enabling.** `backend/db/migrations/00001_extensions.sql` runs
  `CREATE EXTENSION IF NOT EXISTS postgis;` as part of the normal migration run (§3 below) — Cloud SQL
  for PostgreSQL supports the extension out of the box, and the default database user Cloud SQL creates
  already carries the `cloudsqlsuperuser` role the `CREATE EXTENSION` statement needs.
- Note the **instance connection name** — `gcloud sql instances describe sethu-db --format='value(connectionName)'`
  — it looks like `PROJECT_ID:asia-south1:sethu-db`. Cloud Run and the migration step both need it.
- Redis (`REDIS_URL`) is **not part of this deployment**. It only smooths locks/slot-holds/rate-limiting
  — the database is the correctness guard either way (`backend/internal/config/CLAUDE.md`) — and adding
  Memorystore means a Serverless VPC Access connector, which is real extra cost and complexity this
  budget does not need yet. Leave `REDIS_URL` unset; add it later if load actually calls for it.

---

## 2. Container image

There is no `Dockerfile` in `backend/` yet. Add one there (in its own change — this document only
describes what it needs to contain), something close to:

```dockerfile
# backend/Dockerfile
FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /out/api ./cmd/api

FROM gcr.io/distroless/static-debian12
COPY --from=build /out/api /api
# Cloud Run sets $PORT; the app's own ADDR default (:8080) already matches Cloud Run's own default
# port, so nothing further to wire here — see the ADDR/PORT note in §4.
EXPOSE 8080
ENTRYPOINT ["/api"]
```

Build and push to Artifact Registry:

```bash
gcloud artifacts repositories create sethu-care \
  --repository-format=docker --location=asia-south1

gcloud builds submit backend/ \
  --tag asia-south1-docker.pkg.dev/<PROJECT_ID>/sethu-care/api:latest
```

Tag by commit SHA in real use (`api:$(git rev-parse --short HEAD)`), not `:latest` — `:latest` makes
"which code is actually running" a question you can only answer by asking Cloud Run, not by reading the
deploy command.

---

## 3. Run migrations against Cloud SQL

From a machine with the Cloud SQL Auth Proxy (or Cloud Shell, which has it built in):

```bash
cloud-sql-proxy <PROJECT_ID>:asia-south1:sethu-db --port 5433 &

GOOSE_DRIVER=postgres \
GOOSE_DBSTRING="postgres://sethu:<PASSWORD>@127.0.0.1:5433/sethu?sslmode=disable" \
GOOSE_MIGRATION_DIR=backend/db/migrations \
goose up
```

This is the same `goose` the local `make migrate` target already uses (`backend/Makefile`) — only the
`GOOSE_DBSTRING` changes, from the local Docker Postgres to Cloud SQL via the proxy. Run this once
per deploy that adds a migration, before rolling out the new image.

---

## 4. Cloud Run — the two-service split

**The dispatch worker must run exactly once, and Cloud Run autoscales — so the same image is deployed
as two independent services**, distinguished by exactly one environment variable
(`SETHU_DISPATCH_ENABLED`, which already exists from slice 1 — this costs deploy configuration, no
code):

| Service | `SETHU_DISPATCH_ENABLED` | Scaling | Public? |
| --- | --- | --- | --- |
| `sethu-api` | `false` | `min-instances=1`, autoscales up | Yes |
| `sethu-dispatch-worker` | `true` | `min-instances=1 max-instances=1` (pinned) | No |

`cmd/api/main.go` always starts BOTH the HTTP server and the dispatch loop in the same binary; the
`SETHU_DISPATCH_ENABLED` flag is what `dispatch.Worker.Run` checks before it starts its ticker
(`backend/internal/dispatch/dispatch.go`) — `false` makes it log once and return immediately, so the
API service pays no cost for carrying dead code, and the worker service's HTTP server (idle, receiving
no real traffic) is still what answers Cloud Run's own health probe.

Both commands below use `--env-vars-file` (a YAML file of key/value pairs) rather than
`--set-env-vars` — several values here (the DSN, the JWT secret) are long, and one comma-joined
`--set-env-vars` string is easy to get subtly wrong the moment any value itself contains a comma or a
stray trailing separator.

### `sethu-api` — the public service

`env.api.yaml`:

```yaml
APP_ENV: production
ADDR: ":8080"
DATABASE_URL: "user=sethu password=<PASSWORD> dbname=sethu host=/cloudsql/<PROJECT_ID>:asia-south1:sethu-db sslmode=disable"
JWT_SECRET: "<A REAL SECRET — NEVER THE DEV DEFAULT>"
SETHU_DISPATCH_ENABLED: "false"
SETHU_FCM_PROJECT_ID: "<YOUR FIREBASE PROJECT ID>"
SETHU_JOB_LINK_BASE_URL: "https://partner.sethucare.in"
```

```bash
gcloud run deploy sethu-api \
  --image=asia-south1-docker.pkg.dev/<PROJECT_ID>/sethu-care/api:latest \
  --region=asia-south1 \
  --platform=managed \
  --allow-unauthenticated \
  --add-cloudsql-instances=<PROJECT_ID>:asia-south1:sethu-db \
  --min-instances=1 \
  --max-instances=10 \
  --port=8080 \
  --env-vars-file=env.api.yaml
```

**`--min-instances=1` on the API too** (the spec's own emphasis, §9) — without it, Cloud Run scales to
zero when idle and the first request after any quiet period pays a cold start. Go starts fast enough
that this is sub-second rather than severe, but there is no reason to spend it on a customer opening the
app, so the floor costs a little always-on compute instead.

### `sethu-dispatch-worker` — the pinned, non-public service

`env.worker.yaml` — identical to `env.api.yaml` except the two lines noted:

```yaml
APP_ENV: production
ADDR: ":8080"
DATABASE_URL: "user=sethu password=<PASSWORD> dbname=sethu host=/cloudsql/<PROJECT_ID>:asia-south1:sethu-db sslmode=disable"
JWT_SECRET: "<SAME SECRET AS sethu-api>"
SETHU_DISPATCH_ENABLED: "true" # ← the flip
SETHU_FCM_PROJECT_ID: "<YOUR FIREBASE PROJECT ID>"
# No SETHU_JOB_LINK_BASE_URL here — this service never handles a job-link request.
```

```bash
gcloud run deploy sethu-dispatch-worker \
  --image=asia-south1-docker.pkg.dev/<PROJECT_ID>/sethu-care/api:latest \
  --region=asia-south1 \
  --platform=managed \
  --no-allow-unauthenticated \
  --ingress=internal \
  --no-cpu-throttling \
  --add-cloudsql-instances=<PROJECT_ID>:asia-south1:sethu-db \
  --min-instances=1 \
  --max-instances=1 \
  --port=8080 \
  --env-vars-file=env.worker.yaml
```

**`--no-cpu-throttling` is not optional here, and it is the one Cloud Run default that will quietly
break this service if left alone.** Cloud Run's default ("CPU is only allocated during request
processing") is built for request/response workloads; this service's only job is a background ticker
(`dispatch.Worker.Run`, a 5-second loop with no incoming HTTP traffic to trigger CPU allocation), so on
the default setting the loop's CPU gets throttled to near-nothing between the rare requests Cloud Run's
own health checks send it — bookings would sit in `SEARCHING` far longer than the configured
`SETHU_DISPATCH_INTERVAL`, with nothing in the logs to say why. `--no-cpu-throttling` ("CPU is always
allocated") is Cloud Run's documented setting for exactly this shape of workload.

`JWT_SECRET` must be **identical** on both services — they sign/verify against the same technician and
customer sessions; a mismatch means every request from a technician/customer looks unauthenticated on
whichever service disagrees.

`SETHU_FCM_PROJECT_ID` must be set on **both** services, not just the worker. The push send does not
live on the dispatch ticker itself — it is the `outbox.Worker` (`cmd/api/main.go`) reacting to the
`booking.assigned` event, and that outbox worker starts **unconditionally in every instance of this
binary**, regardless of `SETHU_DISPATCH_ENABLED` — so it runs on `sethu-api` too. That is deliberately
safe rather than a duplicate-send risk: the outbox's claim query uses `FOR UPDATE SKIP LOCKED`
(`backend/db/queries/outbox.sql`), which guarantees each event is delivered by exactly one of however
many concurrent workers are polling it — explicitly tested with two concurrent workers against the same
backlog in `backend/internal/outbox/outbox_test.go`. Running the identical binary on both Cloud Run
services is exactly the scenario that test exists to cover, not a coincidence this deployment happens to
get away with.

**`env.api.yaml`/`env.worker.yaml` hold a real secret and a real DB password in plaintext** — fine to
get the first deploy running, not fine to commit or leave lying around. Once the first deploy works,
move `JWT_SECRET` and the password half of `DATABASE_URL` into Secret Manager and reference them with
`--set-secrets` instead (`gcloud secrets create jwt-secret --data-file=-`, then
`--set-secrets=JWT_SECRET=jwt-secret:latest` on both `gcloud run deploy` commands, replacing the
plaintext value in the YAML file). Delete the YAML files (or keep only the non-secret keys in them)
once that is done.

### The Cloud Run service account needs FCM send permission

`cmd/api/main.go`'s `googleAccessToken` mints the FCM bearer from Application Default Credentials — on
Cloud Run that is the **service's own runtime service account**, with no key file to manage. Grant it
the role FCM's HTTP v1 API needs:

```bash
gcloud projects add-iam-policy-binding <PROJECT_ID> \
  --member="serviceAccount:<PROJECT_NUMBER>-compute@developer.gserviceaccount.com" \
  --role="roles/firebasemessaging.admin"
```

(Substitute the actual runtime service account if either Cloud Run service was deployed with
`--service-account=<custom-sa>` rather than the default compute service account.)

---

## 5. Environment variables — full reference

Every variable `backend/internal/config/config.go` reads, and what happens if it is left unset (most are
optional — empty means "this feature is off", not "boot fails"):

| Variable | Required on | Empty means | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | both | — (boot fails without a reachable DB) | Unix-socket DSN via `--add-cloudsql-instances`, see §4 |
| `APP_ENV` | both | defaults to `development` | Set `production` — surfaces on `/admin/version` |
| `ADDR` | both | defaults to `:8080` | Matches Cloud Run's own default `$PORT`; the app reads `ADDR`, **not** `$PORT` directly — if you ever pass `--port` other than 8080 to `gcloud run deploy`, set `ADDR` to match, or the container never binds where Cloud Run expects |
| `JWT_SECRET` | both, **identical** | falls back to an insecure dev default (`UsingDevJWTSecret`) | Generate one real value (`openssl rand -base64 48`), use it on both services |
| `JWT_TTL` | optional | defaults `24h` | |
| `REDIS_URL` | optional | flow layer runs without smoothing | Not part of this deployment, see §1 |
| `SETHU_DISPATCH_ENABLED` | both, **opposite values** | defaults `true` | `false` on `sethu-api`, `true` on `sethu-dispatch-worker` — this is the entire two-service split |
| `SETHU_DISPATCH_INTERVAL` / `_TIMEOUT` / `_BATCH` / `_CANDIDATES` | optional | sane defaults (5s / 10m / 50 / 5) | Worker only, functionally |
| `SETHU_FCM_PROJECT_ID` | both | **push disabled** — `NoopSender` runs, drops every send, logs loudly | The Firebase project id (§6) |
| `SETHU_JOB_LINK_BASE_URL` | both | defaults `https://sethucare.in` | Must match the provider app's real host — see §0 |
| `SETHU_JOB_LINK_TTL` | optional | defaults 7 days | Hygiene backstop only, not the link's real validity rule |
| `SETHU_DEV_OTP` | **must be unset/false in production** | off | Echoes OTP codes in the HTTP response — dev only |
| `SETHU_DEMO_PHONE` / `SETHU_DEMO_OTP` | optional | disabled | App Store review bypass for one reserved number — never a real user's phone |
| `SETHU_CANCEL_WINDOW` | optional | defaults 1 minute | |
| `SETHU_HOURS_OPEN_MINUTE` / `_CLOSE_MINUTE` | optional | both `0` = always open | |
| `SETHU_FAILED_CREDIT_PAISE` | optional | defaults ₹100 | |
| `SETHU_UPI_VPA` / `SETHU_UPI_PAYEE` | optional | sensible defaults | |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | needed for photo upload to work | photo signing fails | Not a GCP concern — a separate vendor |
| `MSG91_AUTH_KEY` / `_SENDER_ID` / `_OTP_TEMPLATE_ID` | needed for real OTP SMS | codes only logged, never sent | Not a GCP concern |
| `RAZORPAY_KEY_ID` / `_KEY_SECRET` / `_WEBHOOK_SECRET` | needed for hosted payment links | customer gets a UPI intent instead | Not a GCP concern |

`GOOGLE_APPLICATION_CREDENTIALS` is deliberately **absent** from both service configs — on Cloud Run,
Application Default Credentials resolve from the attached service account automatically (§4's IAM
grant), so a key file would be one more secret to rotate for no benefit. Only set it if you ever run
this binary somewhere that is not GCP compute.

---

## 6. FCM / push — one integration, not two

Per spec §2: the Apple Push Notification key is uploaded **to Firebase**, so Firebase Cloud Messaging is
the single integration point for both platforms — the backend (`internal/push`) only ever talks to FCM's
HTTP v1 API, never APNs directly.

1. **Firebase console** → Project settings → Cloud Messaging.
2. Under **Apple app configuration**, upload the `.p8` APNs Auth Key, its Key ID, and your Apple Team ID.
   *(This is the credential Step 5 of the provider-app-slice-2 plan is blocked on — the user must supply
   these three values; nothing downstream of this document can proceed without them.)*
3. Register the iOS app (`in.sethucare.provider`) and Android app (matching `applicationId`) in the same
   Firebase project. Download `GoogleService-Info.plist` → `frontend/apps/provider/ios/App/App/`, and
   `google-services.json` → `frontend/apps/provider/android/app/` (also blocked on the user — a Firebase
   project the user creates and owns).
4. Set `SETHU_FCM_PROJECT_ID` (§5) on **both** Cloud Run services to that Firebase project's id (Project
   settings → General → "Project ID", not the display name).
5. Grant the Cloud Run service account `roles/firebasemessaging.admin` (§4).

A stale device token is not an outage: `internal/push`'s FCM sender deletes the row on an `Unregistered`
response rather than retrying (§2 of the design spec) — nothing here needs a retry policy of its own.

---

## 7. Firebase Hosting — four static sites, one project

All four frontends are static builds (`frontend/apps/{customer,provider,admin}` are Vite SPAs;
`frontend/apps/landing` is already configured for Next.js static export — `output: "export"` in its
`next.config.ts` — so the "does the landing page need SSR" question the spec leaves open is already
closed: it doesn't, and it joins the other three on Hosting). Firebase Hosting supports multiple sites
per project ("Hosting targets"), which is what lets one Firebase project serve all four.

### One-time: create the four hosting sites and wire targets

```bash
firebase hosting:sites:create sethu-landing
firebase hosting:sites:create sethu-customer
firebase hosting:sites:create sethu-provider
firebase hosting:sites:create sethu-admin

firebase target:apply hosting landing  sethu-landing
firebase target:apply hosting customer sethu-customer
firebase target:apply hosting provider sethu-provider
firebase target:apply hosting admin    sethu-admin
```

### `firebase.json`, at the repo root (or wherever you keep Firebase config)

```json
{
  "hosting": [
    {
      "target": "landing",
      "public": "frontend/apps/landing/out",
      "ignore": ["firebase.json", "**/.*"],
      "rewrites": [{ "source": "**", "destination": "/index.html" }]
    },
    {
      "target": "customer",
      "public": "frontend/apps/customer/dist",
      "ignore": ["firebase.json", "**/.*"],
      "rewrites": [{ "source": "**", "destination": "/index.html" }]
    },
    {
      "target": "provider",
      "public": "frontend/apps/provider/dist",
      "ignore": ["firebase.json", "**/.*"],
      "rewrites": [
        {
          "source": "/j/**",
          "destination": "/index.html"
        },
        { "source": "**", "destination": "/index.html" }
      ]
    },
    {
      "target": "admin",
      "public": "frontend/apps/admin/dist",
      "ignore": ["firebase.json", "**/.*"],
      "rewrites": [{ "source": "**", "destination": "/index.html" }]
    }
  ]
}
```

**The `/j/**` rewrite on the `provider` target is what closes the open deployment risk slice 1
recorded** (`frontend/apps/provider/CLAUDE.md`'s "DEPLOYMENT RISK" section, and
`frontend/apps/provider/public/_redirects`'s own comment): `/j/:token` is an ops break-glass SMS link,
opened cold — the very first request the host ever sees for that path is a full page load, not a
client-side route, so without a fallback the host 404s on the literal path and every break-glass link is
broken on first open. A catch-all `"source": "**"` rewrite already covers it (Firebase Hosting rewrites
are a fallback, evaluated after any real static file match, exactly like `public/_redirects`'s own
`/* /index.html 200` already does for Netlify/Cloudflare) — the explicit `/j/**` entry above is written
out anyway so the intent is not left to "the catch-all happens to cover it", since this is precisely the
path slice 1 got bitten by once already. `public/_redirects` itself is inert on Firebase Hosting (it does
nothing here — it is Netlify/Cloudflare Pages syntax) and stays in the repo for whichever host reads it,
per its own comment; it costs nothing to keep and this rewrite is Firebase's actual equivalent.

### Build with the right API URL, then deploy

Every SPA reads its backend URL from `VITE_API_URL` **at build time** (Vite bakes it into the static
bundle — there is no runtime config file to change after the fact):

```bash
cd frontend
VITE_API_URL=https://api.sethucare.in pnpm --filter customer build
VITE_API_URL=https://api.sethucare.in pnpm --filter provider build
VITE_API_URL=https://api.sethucare.in pnpm --filter admin build
pnpm --filter landing build

firebase deploy --only hosting
```

(`firebase deploy --only hosting` deploys every target defined in `firebase.json` in one pass; use
`--only hosting:provider` etc. to deploy a single site.)

### Custom domains

In the Firebase console, Hosting → each site → "Add custom domain", then follow the shown DNS records
(a `TXT` record for verification, then an `A`/`CNAME` per Firebase's instructions — these are minted
per-site and cannot be guessed ahead of time). Map:

- `sethucare.in` (apex) → `sethu-landing`
- `app.sethucare.in` → `sethu-customer`
- `partner.sethucare.in` → `sethu-provider`
- `ops.sethucare.in` → `sethu-admin`

For the API's own custom domain — **check this before relying on it**: Cloud Run's direct
`domain-mappings` feature has historically only had full (automatic TLS) support in a handful of
regions (`us-central1`, `europe-west1`, `asia-east1`), and `asia-south1` may not be one of them. Try:

```bash
gcloud beta run domain-mappings create \
  --service=sethu-api \
  --domain=api.sethucare.in \
  --region=asia-south1
```

If that command refuses the region, the documented fallback is an external HTTPS Application Load
Balancer in front of `sethu-api` via a **serverless NEG** (`gcloud compute network-endpoint-groups
create ... --network-endpoint-type=serverless --cloud-run-service=sethu-api`), with the custom domain
and its managed TLS certificate on the load balancer instead of on Cloud Run directly. Either way, add
whatever DNS record the tool prints. **Do not map a domain to `sethu-dispatch-worker`** either way — it
has no public API surface (`--ingress=internal`, §4) and mapping a domain to it would just give the
internet a URL for a service that refuses every request.

---

## 8. Order of operations, end to end

1. Cloud SQL instance up (§1).
2. Migrations applied via the proxy (§3) — includes `CREATE EXTENSION postgis`.
3. Image built and pushed (§2).
4. Both Cloud Run services deployed (§4), with real `JWT_SECRET`/`DATABASE_URL`/`SETHU_FCM_PROJECT_ID`.
5. IAM grant for FCM send (§4).
6. Firebase project has the Apple key + both apps' config files uploaded (§6) — **blocked on the user**.
7. Frontends built with `VITE_API_URL` pointed at the real API domain, then `firebase deploy` (§7).
8. Custom domains mapped (§7), DNS propagated.
9. Smoke test: `curl https://api.sethucare.in/health` returns `200`; open each Firebase Hosting URL;
   open a `/j/<token>` link cold (not from within the app) and confirm it does not 404.

Steps 6 (and the native `google-services.json`/`GoogleService-Info.plist` files) are the same
credentials the provider-app-slice-2 plan's Task 14 is blocked on — see that task's report for exactly
what is still needed from the user before push notifications work end to end.
