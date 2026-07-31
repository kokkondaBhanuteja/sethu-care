# Provider App (Slice 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `apps/provider` from a one-page SMS job link into the technician's real app — session login, availability, today's jobs, cash visibility — with push notifications replacing the assignment SMS as the only routine channel.

**Architecture:** Six backend tasks land the contract first (login audience, `/me/profile`, cash history, completed-today jobs, device tokens, push sender). Eight frontend tasks then build the app on that contract: the shared shell moves to `@sethu/ui-web` behind a slot, the provider app gains a session boot, and each screen lands as a props-only `Body` plus a data-owning `Screen` so Storybook reviews real components with no faked transport.

**Tech Stack:** Go 1.23 modular monolith · huma v2 · sqlc + goose + PostGIS · pgx v5 · React 19 · React Router 7 · TanStack Query · zustand · Tailwind 4 · Capacitor 7 · Vitest · Storybook 8

## Global Constraints

- **No single-letter identifiers** anywhere, in either language.
- **Never hand-edit generated code:** `backend/internal/storage/sqlcgen`, `backend/api/openapi.yaml`, `frontend/packages/api-client/src/generated`. Regenerate with `make generate` / `make openapi` / `pnpm api:generate`.
- **Contract changes ripple in one commit:** handler → `make openapi` → `pnpm api:generate`. Schema change → `make generate`. New enum value → Go constant + DB CHECK + `internal/schema/drift_test.go` entry, together.
- **Backend gate:** `make -C backend check` (lint + openapi drift + `go test -race`) must be green before every commit.
- **Frontend gate:** `pnpm turbo build && pnpm turbo typecheck && pnpm lint && pnpm format:check && pnpm i18n:check` green before every commit. Note `pnpm lint` is a root `eslint .` — `turbo lint` runs nothing and reports success.
- **i18n:** every user-facing string is a key present in **en + hi + te** in the same commit. `pnpm i18n:check` gates this.
- **`@sethu/ui-web` contract:** exported cva variants, token utilities only (no `[#hex]`, no `[Npx]`), 44px minimum touch targets, `.tsx` ≤ 150 lines, component + story + test + barrel export in the same change, and **no `@sethu/i18n` import** — text arrives as props.
- **Frontend boundaries:** apps never import apps; features never import sibling features; server state lives only in TanStack Query; `@sethu/domain` is a pure leaf and must not import `@sethu/api-client`.
- **Every touched folder's `CLAUDE.md` is updated in the same commit.**
- **Conventional Commits** per `.claude/skills/git-conventions/SKILL.md`. Branch: `feat/be-fe-restructure`. Commit only; **never push** — pushes run from the user's shell.
- **`bookings.cancellable_until` is authoritative for cancel windows**; never recompute client-side.
- **Standing responses carry the enum only** — never `SuspendReason`, never `standingSnapshot.Note`.

---

## File Structure

**Backend — create:**

| Path | Responsibility |
|---|---|
| `db/migrations/00028_device_tokens.sql` | `device_tokens` table |
| `db/queries/devicetokens.sql` | register / list-by-user / delete-by-token |
| `internal/push/push.go` | `Sender` interface, `Service`, `Notification` type |
| `internal/push/fcm.go` | The FCM HTTP v1 sender |
| `internal/push/noop.go` | The sender used when FCM is unconfigured |
| `internal/push/CLAUDE.md` | Package doc |
| `internal/httpapi/devices.go` | `POST /me/devices`, `DELETE /me/devices/{token}` |
| `internal/httpapi/profile.go` | `GET /me/profile` |

**Backend — modify:**

| Path | Change |
|---|---|
| `internal/identity/service.go:148` | `VerifyOTP` takes an `Audience`; demo path gated too |
| `internal/httpapi/auth.go` | `audience` on the verify request; `GET /me/profile` registration |
| `internal/providerops/profile.go` | `TechnicianSelfState` read |
| `internal/app/consumers.go:80` | `booking.assigned` sends push, not SMS |
| `internal/ledger/service.go` | `DepositHistoryForTechnician` |
| `internal/httpapi/cash.go` | `/me/cash` returns `recent_deposits` |
| `db/queries/booking.sql` | `ListTechnicianJobs` includes completed-today |

**Frontend — create:**

| Path | Responsibility |
|---|---|
| `packages/ui-web/src/components/MobileShell.tsx` | Frame; tab bar as a slot |
| `packages/ui-web/src/components/AppBar.tsx` | Top bar; `backLabel` as a prop |
| `packages/ui-web/src/components/ActionBar.tsx` | Sticky decision bar |
| `apps/provider/src/routes/routes.constants.ts` | The only place a provider URL is written |
| `apps/provider/src/routes/RequireSession.tsx` | Session guard |
| `apps/provider/src/features/auth/*` | Phone → OTP sign-in |
| `apps/provider/src/features/push/*` | Permission gate + token registration |
| `apps/provider/src/features/today/*` | Today's jobs |
| `apps/provider/src/features/availability/*` | Online switch + location while online |
| `apps/provider/src/features/account/*` | Profile, cash, clearing log, sign out |

---

## Task 1: Login audience — stop the shared endpoint registering technicians

**Files:**
- Modify: `backend/internal/identity/service.go:148-193` (`VerifyOTP`), `:153-158` (demo path)
- Modify: `backend/internal/httpapi/auth.go` (verify request DTO)
- Test: `backend/internal/httpapi/auth_test.go`

**Interfaces:**
- Consumes: nothing.
- Produces: `identity.Audience` (`string`), constants `identity.AudienceCustomer = "customer"` and `identity.AudienceTechnician = "technician"`, `identity.ParseAudience(raw string) (Audience, error)`, and the new signature `VerifyOTP(ctx context.Context, phone, code string, audience Audience) (User, error)`. Task 8 sends `audience: "technician"` from the provider app.

- [ ] **Step 1: Write the failing tests**

Add to `backend/internal/httpapi/auth_test.go`:

```go
// A technician-audience verify for a phone nobody has provisioned must refuse AND write no user row.
// Creating a junk CUSTOMER here is the whole bug: the technician mistypes a digit, gets a successful
// login, and lands in an empty app with an account that will confuse every later lookup.
func TestVerifyTechnicianAudienceRefusesUnknownPhone(t *testing.T) {
	env := newEnv(t)
	unknownPhone := "+919000000123"

	env.requestOTP(t, unknownPhone)
	response := env.do(t, http.MethodPost, "/auth/verify",
		fmt.Sprintf(`{"phone":%q,"code":"000000","audience":"technician"}`, unknownPhone), "")
	if response.code != http.StatusUnauthorized {
		t.Fatalf("technician verify with unknown phone = %d, want 401", response.code)
	}

	var userCount int
	if err := env.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM users WHERE phone = $1`, unknownPhone).Scan(&userCount); err != nil {
		t.Fatalf("counting users: %v", err)
	}
	if userCount != 0 {
		t.Fatalf("users rows for unknown technician phone = %d, want 0", userCount)
	}
}

// An ABSENT audience must behave exactly as today. Every installed customer build omits the field,
// so any other default breaks sign-in for every existing user the moment this deploys.
func TestVerifyAbsentAudienceStillCreatesCustomer(t *testing.T) {
	env := newEnv(t)
	newPhone := "+919000000124"

	code := env.requestOTP(t, newPhone)
	response := env.do(t, http.MethodPost, "/auth/verify",
		fmt.Sprintf(`{"phone":%q,"code":%q}`, newPhone, code), "")
	if response.code != http.StatusOK {
		t.Fatalf("verify with no audience = %d, want 200", response.code)
	}

	var role string
	if err := env.pool.QueryRow(t.Context(),
		`SELECT role FROM users WHERE phone = $1`, newPhone).Scan(&role); err != nil {
		t.Fatalf("reading created user: %v", err)
	}
	if role != "CUSTOMER" {
		t.Fatalf("role = %q, want CUSTOMER", role)
	}
}
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
cd backend && go test ./internal/httpapi/ -run 'TestVerify.*Audience' -race -v
```

Expected: FAIL — `audience` is not a field on the request, so the technician case returns 200 and creates a customer.

- [ ] **Step 3: Add the Audience vocabulary**

Create `backend/internal/identity/audience.go`:

```go
package identity

import "fmt"

// Audience is which app a login is for. It exists because the login endpoint is SHARED between
// customers and technicians while REGISTRATION is not: an unknown phone is a new customer, and
// must never be a new technician.
type Audience string

const (
	// AudienceCustomer is find-or-create. Self-registration is correct for customers.
	AudienceCustomer Audience = "customer"
	// AudienceTechnician is find-ONLY. Technicians are provisioned on application approval.
	AudienceTechnician Audience = "technician"
)

// ParseAudience maps the wire value. An EMPTY string is AudienceCustomer, deliberately: every
// customer build already deployed omits the field, so any other default breaks their sign-in the
// moment this ships — and it fails as a generic OTP error, which reads like a bad code.
func ParseAudience(raw string) (Audience, error) {
	switch Audience(raw) {
	case "", AudienceCustomer:
		return AudienceCustomer, nil
	case AudienceTechnician:
		return AudienceTechnician, nil
	default:
		return "", fmt.Errorf("identity: unknown audience %q", raw)
	}
}
```

- [ ] **Step 4: Thread the audience through VerifyOTP**

In `backend/internal/identity/service.go`, change the signature and both `findOrCreateCustomer` call sites:

```go
// VerifyOTP checks a code and, on success, returns the user.
//
// The audience decides whether an unknown phone becomes an account. CUSTOMER is find-or-create;
// TECHNICIAN is find-only, because technicians are provisioned when their application is approved
// and a self-registered one would be an empty account with no skills, zone or documents.
func (service *Service) VerifyOTP(ctx context.Context, phone, code string, audience Audience) (User, error) {
	queries := sqlcgen.New(service.pool)

	// App Review bypass: the reserved number accepts only the fixed code.
	if service.isDemo(phone) {
		if code != service.demoCode {
			return User{}, ErrOtpInvalid
		}
		return service.resolveUser(ctx, queries, phone, audience)
	}

	// ... challenge lookup, attempt cap, bcrypt compare, consume — all unchanged ...

	return service.resolveUser(ctx, queries, phone, audience)
}

// resolveUser applies the audience rule. The demo path routes through here too: gating only the
// ordinary path would leave account creation open through a second door.
func (service *Service) resolveUser(ctx context.Context, queries *sqlcgen.Queries, phone string, audience Audience) (User, error) {
	if audience == AudienceTechnician {
		return service.findTechnician(ctx, queries, phone)
	}
	return service.findOrCreateCustomer(ctx, queries, phone)
}

// findTechnician resolves an EXISTING technician and writes nothing.
//
// Every refusal is ErrOtpInvalid — identical to a wrong code or an expired one. A distinct
// "not a technician" error would turn this endpoint into an oracle for which numbers are staff.
func (service *Service) findTechnician(ctx context.Context, queries *sqlcgen.Queries, phone string) (User, error) {
	row, err := queries.GetUserByPhone(ctx, phone)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrOtpInvalid
	}
	if err != nil {
		return User{}, fmt.Errorf("reading user: %w", err)
	}
	if !row.IsActive {
		return User{}, ErrOtpInvalid
	}
	role, err := ParseRole(row.Role)
	if err != nil {
		return User{}, err
	}
	if role != RoleTechnician {
		return User{}, ErrOtpInvalid
	}
	return User{ID: row.ID, Phone: row.Phone, Role: role, Name: row.Name}, nil
}
```

If `GetUserByPhone` does not already exist in `db/queries/identity.sql`, add it and run `make generate`:

```sql
-- name: GetUserByPhone :one
SELECT id, phone, name, role, is_active FROM users WHERE phone = $1;
```

- [ ] **Step 5: Accept the field on the wire**

In `backend/internal/httpapi/auth.go`, add to the verify request struct and handler:

```go
type verifyRequest struct {
	Phone string `json:"phone"`
	Code  string `json:"code"`
	// Audience is which app is signing in. ABSENT MEANS CUSTOMER — see identity.ParseAudience.
	Audience string `json:"audience,omitempty" enum:"customer,technician" doc:"Which app is signing in. Absent means customer."`
}
```

In the handler body, before calling `VerifyOTP`:

```go
audience, err := identity.ParseAudience(input.Body.Audience)
if err != nil {
	return nil, toHumaError(handler.log, &badRequestError{msg: err.Error()})
}
user, err := handler.identity.VerifyOTP(ctx, input.Body.Phone, input.Body.Code, audience)
```

- [ ] **Step 6: Fix every other call site**

```bash
cd backend && grep -rn "VerifyOTP(" --include="*.go" . | grep -v "func (service \*Service) VerifyOTP"
```

Pass `identity.AudienceCustomer` at each — existing callers are all customer flows.

- [ ] **Step 7: Run the tests to verify they pass**

```bash
cd backend && go test ./internal/httpapi/ -run 'TestVerify.*Audience' -race -v
```

Expected: PASS, both.

- [ ] **Step 8: Regenerate the contract and run the full gate**

```bash
cd backend && make openapi && make -C . check
cd ../frontend && pnpm api:generate && pnpm turbo typecheck
```

- [ ] **Step 9: Update `internal/identity/CLAUDE.md`**

Under Responsibilities, replace the `VerifyOTP` line with:

```markdown
- `VerifyOTP(ctx, phone, code, audience)` — check code, consume the challenge, return the `User`.
  **The audience decides whether an unknown phone becomes an account**: `AudienceCustomer`
  (and an ABSENT audience, for compatibility with every deployed customer build) is find-or-create;
  `AudienceTechnician` is find-only and writes nothing. Every technician refusal is `ErrOtpInvalid`,
  so the endpoint cannot be used to enumerate which numbers are staff. The demo-account bypass
  routes through the same rule — gating only the ordinary path leaves a second door open.
```

- [ ] **Step 10: Commit**

```bash
git add backend/internal/identity backend/internal/httpapi backend/api/openapi.yaml \
        backend/db/queries backend/internal/storage/sqlcgen \
        frontend/packages/api-client/src/generated
git commit -m "feat(identity): gate account creation on the login audience

The shared login endpoint also performed registration: findOrCreateCustomer
wrote a CUSTOMER row for any phone it did not recognise. In the provider app
a technician who mistypes one digit got a successful login, a junk customer
account, and an empty app.

VerifyOTP now takes an audience. Customer is find-or-create as before;
technician is find-only and writes no row. An ABSENT audience means customer,
so every deployed customer build keeps working unchanged. The demo-account
bypass routes through the same rule rather than around it.

Refusals stay ErrOtpInvalid so the endpoint cannot enumerate staff numbers."
```

---

## Task 2: `GET /me/profile` — the technician's own state

**Files:**
- Create: `backend/internal/httpapi/profile.go`
- Modify: `backend/internal/providerops/profile.go`
- Test: `backend/internal/httpapi/profile_test.go`

**Interfaces:**
- Consumes: Task 1's audience (technician sessions exist).
- Produces: `providerops.TechnicianSelfState{Online bool, Standing Standing, SuspendedUntil *time.Time}` and `func (service *Service) SelfState(ctx context.Context, technicianID uuid.UUID) (TechnicianSelfState, error)`. Task 10 reads the resulting `GET /me/profile` response `{online, standing, suspended_until}`.

- [ ] **Step 1: Write the failing tests**

Create `backend/internal/httpapi/profile_test.go`:

```go
package httpapi_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// The screen exists so a technician can see the state ops put them in. Reading it back is the
// entire contract.
func TestProfileReturnsOwnAvailability(t *testing.T) {
	env := newEnv(t)
	technicianToken := env.technicianToken(t)

	if response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken); response.code != http.StatusOK {
		t.Fatalf("setAvailability = %d, want 200", response.code)
	}

	response := env.do(t, http.MethodGet, "/me/profile", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/profile = %d, want 200", response.code)
	}
	var body struct {
		Online   bool   `json:"online"`
		Standing string `json:"standing"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding profile: %v", err)
	}
	if !body.Online {
		t.Error("online = false after setting availability true")
	}
	if body.Standing != "ACTIVE" {
		t.Errorf("standing = %q, want ACTIVE", body.Standing)
	}
}

// THE SECURITY TEST. SuspendReason includes fraud_suspected and the ops note is free text.
// Echoing either tells a technician under investigation that they are under investigation.
func TestProfileNeverLeaksSuspendReasonOrNote(t *testing.T) {
	env := newEnv(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.suspendTechnician(t, technicianID, "fraud_suspected", "escalated to legal, do not disclose")

	response := env.do(t, http.MethodGet, "/me/profile", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/profile = %d, want 200", response.code)
	}
	for _, forbidden := range []string{"fraud_suspected", "escalated to legal", "do not disclose"} {
		if strings.Contains(response.body, forbidden) {
			t.Errorf("profile body leaked %q; body = %s", forbidden, response.body)
		}
	}

	var body struct {
		Standing string `json:"standing"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding profile: %v", err)
	}
	if body.Standing != "SUSPENDED" {
		t.Errorf("standing = %q, want SUSPENDED", body.Standing)
	}
}

// A customer has no technician row; the route is technician-only.
func TestProfileRefusesCustomer(t *testing.T) {
	env := newEnv(t)
	if response := env.do(t, http.MethodGet, "/me/profile", "", env.customerToken(t)); response.code != http.StatusForbidden {
		t.Errorf("customer GET /me/profile = %d, want 403", response.code)
	}
}
```

Add the helpers this needs to the existing test env file, alongside the current token helpers:

```go
// technicianWithToken returns both the id and a session token, for tests that must act on the
// technician through an admin path as well as call as them.
func (env *testEnv) technicianWithToken(t *testing.T) (uuid.UUID, string) {
	t.Helper()
	technicianID := env.provisionTechnician(t)
	return technicianID, env.tokenFor(t, technicianID)
}

// suspendTechnician writes a standing directly, so the test does not depend on the admin HTTP
// surface staying shaped as it is today.
func (env *testEnv) suspendTechnician(t *testing.T, technicianID uuid.UUID, reasonCode, note string) {
	t.Helper()
	_, err := env.pool.Exec(t.Context(),
		`INSERT INTO provider_admin_states (technician_id, standing, reason_code, note, suspended_until, version)
		 VALUES ($1, 'SUSPENDED', $2, $3, now() + interval '7 days', 1)
		 ON CONFLICT (technician_id) DO UPDATE
		   SET standing = 'SUSPENDED', reason_code = $2, note = $3,
		       suspended_until = now() + interval '7 days', version = provider_admin_states.version + 1`,
		technicianID, reasonCode, note)
	if err != nil {
		t.Fatalf("suspending technician: %v", err)
	}
}
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
cd backend && go test ./internal/httpapi/ -run TestProfile -race -v
```

Expected: FAIL with 404 — the route does not exist.

- [ ] **Step 3: Add the providerops read**

Append to `backend/internal/providerops/profile.go`:

```go
// TechnicianSelfState is what a technician may know about their own standing.
//
// It carries the standing ENUM and nothing else. SuspendReason includes fraud_suspected and Note
// is ops free-text; either one tells a technician under investigation that they are under
// investigation, which hands them time to act and defeats the suspension. The app shows the state
// and "contact ops".
//
// on_leave is deliberately absent: no code path writes it, so it would ship as a field that is
// always false — worse than missing, because the next person builds a leave banner on a value that
// never changes.
type TechnicianSelfState struct {
	Online         bool
	Standing       Standing
	SuspendedUntil *time.Time
}

// SelfState composes the technician's availability with their admin standing.
//
// TWO reads, because two packages own the halves: availability lives in `technicians`, which
// identity owns and providerops reads, and standing lives in `provider_admin_states`, which this
// package owns. A missing standing row is ACTIVE, exactly as standingForUpdate treats it.
func (service *Service) SelfState(ctx context.Context, technicianID uuid.UUID) (TechnicianSelfState, error) {
	queries := sqlcgen.New(service.pool)

	online, err := queries.TechnicianIsOnline(ctx, technicianID)
	if errors.Is(err, pgx.ErrNoRows) {
		return TechnicianSelfState{}, ErrProviderNotFound
	}
	if err != nil {
		return TechnicianSelfState{}, fmt.Errorf("reading availability: %w", err)
	}

	state := TechnicianSelfState{Online: online, Standing: StandingActive}

	row, err := queries.GetProviderStandingVersion(ctx, technicianID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// Never acted on: ACTIVE.
	case err != nil:
		return TechnicianSelfState{}, fmt.Errorf("reading standing: %w", err)
	default:
		standing, parseErr := ParseStanding(row.Standing)
		if parseErr != nil {
			return TechnicianSelfState{}, parseErr
		}
		state.Standing = standing
		if row.SuspendedUntil.Valid {
			until := row.SuspendedUntil.Time
			state.SuspendedUntil = &until
		}
	}
	return state, nil
}
```

Add to `backend/db/queries/provider.sql` (and confirm `GetProviderStandingVersion` selects `suspended_until`; extend it if not):

```sql
-- name: TechnicianIsOnline :one
SELECT is_online FROM technicians WHERE user_id = $1;
```

Run `make generate`.

- [ ] **Step 4: Add the handler**

Create `backend/internal/httpapi/profile.go`:

```go
package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
)

// ProfileHandler serves the technician's own state. It is the READ half of /me/availability,
// which is write-only — and without it every fallback is wrong: assume offline and an online
// technician toggles themselves off; assume online and they wait for work that is not coming;
// remember it locally and it drifts, actively so once ops forces them offline.
type ProfileHandler struct {
	providers *providerops.Service
	log       *slog.Logger
}

func NewProfileHandler(providers *providerops.Service, log *slog.Logger) *ProfileHandler {
	return &ProfileHandler{providers: providers, log: log}
}

func (handler *ProfileHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "myProfile", Method: http.MethodGet, Path: "/me/profile",
		Summary: "My availability and standing", Tags: []string{"Auth"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleTechnician),
	}, handler.myProfile)
}

type myProfileOutput struct {
	Body struct {
		Online bool `json:"online"`
		// Standing is the ENUM ONLY. The reason code and the ops note are deliberately absent —
		// see providerops.TechnicianSelfState.
		Standing       string     `json:"standing" enum:"ACTIVE,SUSPENDED,BLOCKED"`
		SuspendedUntil *time.Time `json:"suspended_until,omitempty"`
	}
}

func (handler *ProfileHandler) myProfile(ctx context.Context, _ *struct{}) (*myProfileOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	state, err := handler.providers.SelfState(ctx, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &myProfileOutput{}
	out.Body.Online = state.Online
	out.Body.Standing = string(state.Standing)
	out.Body.SuspendedUntil = state.SuspendedUntil
	return out, nil
}
```

- [ ] **Step 5: Wire it into the router**

In `backend/cmd/api/main.go`, next to the other handler registrations:

```go
httpapi.NewProfileHandler(providerOpsService, logger).RegisterHuma(api)
```

- [ ] **Step 6: Run the tests to verify they pass**

```bash
cd backend && go test ./internal/httpapi/ -run TestProfile -race -v
```

Expected: PASS, all three.

- [ ] **Step 7: Regenerate and gate**

```bash
cd backend && make openapi && make -C . check
cd ../frontend && pnpm api:generate && pnpm turbo typecheck
```

- [ ] **Step 8: Update `internal/providerops/CLAUDE.md`**

Add under Responsibilities:

```markdown
- `SelfState(id)` — the technician's OWN view: availability + standing enum. **Returns the standing
  enum only** — never the reason code, never the note. `SuspendReason` includes `fraud_suspected`
  and the note is ops free-text, so echoing either tips off a technician under investigation.
  `on_leave` is absent because nothing writes it. Serves `GET /me/profile`.
```

- [ ] **Step 9: Commit**

```bash
git add backend/internal/providerops backend/internal/httpapi backend/db/queries \
        backend/internal/storage/sqlcgen backend/cmd/api backend/api/openapi.yaml \
        frontend/packages/api-client/src/generated
git commit -m "feat(providerops): add GET /me/profile for the technician's own state

/me/availability is write-only, so the provider app had no way to read the
state ops put a technician in. Every fallback is wrong: assume offline and an
online technician toggles themselves off; assume online and they wait for work
that is not coming; cache it locally and it drifts the moment ops acts.

Returns availability and the standing ENUM only. The suspend reason code and
the ops note are deliberately withheld - SuspendReason includes fraud_suspected
and the note is free text, so echoing either tells a technician under
investigation that they are under investigation.

on_leave is omitted because no code path writes it; a field that always reads
false is worse than a missing one."
```

---

## Task 3: Cash clearing log

**Files:**
- Modify: `backend/db/queries/ledger.sql`, `backend/internal/ledger/service.go`, `backend/internal/httpapi/cash.go`
- Test: `backend/internal/httpapi/cash_test.go`

**Interfaces:**
- Consumes: nothing.
- Produces: `ledger.CashDeposit{BookingID uuid.UUID, AmountPaise money.Money, DepositedAt time.Time, ReceivedByName string}` and `func (service *Service) DepositHistoryForTechnician(ctx context.Context, technicianID uuid.UUID, limit int32) ([]CashDeposit, error)`. Task 11 renders the resulting `recent_deposits` array.

- [ ] **Step 1: Write the failing test**

Add to `backend/internal/httpapi/cash_test.go`:

```go
// A balance with no history is not accountable. A technician hands over cash, the number does not
// move until an admin gets to it, and they cannot tell "not yet recorded" from "not recorded at
// all" - nor prove tomorrow what they already paid. That is the dispute the cash-custody exit
// criterion exists to prevent, reproduced inside the app.
func TestMyCashListsRecentDeposits(t *testing.T) {
	env := newEnv(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	bookingID := env.completedCashBooking(t, technicianID)

	if response := env.do(t, http.MethodPost, "/me/cash/deposit",
		fmt.Sprintf(`{"booking_id":%q}`, bookingID), technicianToken); response.code != http.StatusCreated {
		t.Fatalf("deposit = %d, want 201", response.code)
	}

	response := env.do(t, http.MethodGet, "/me/cash", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/cash = %d, want 200", response.code)
	}
	var body struct {
		Outstanding    string `json:"outstanding"`
		RecentDeposits []struct {
			BookingID   string `json:"booking_id"`
			Amount      string `json:"amount"`
			DepositedAt string `json:"deposited_at"`
		} `json:"recent_deposits"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding cash: %v", err)
	}
	if len(body.RecentDeposits) != 1 {
		t.Fatalf("recent_deposits length = %d, want 1", len(body.RecentDeposits))
	}
	if body.RecentDeposits[0].BookingID != bookingID {
		t.Errorf("deposit booking = %q, want %q", body.RecentDeposits[0].BookingID, bookingID)
	}
	if body.RecentDeposits[0].DepositedAt == "" {
		t.Error("deposited_at is empty; a clearing with no timestamp proves nothing")
	}
}
```

- [ ] **Step 2: Run it to verify it fails**

```bash
cd backend && go test ./internal/httpapi/ -run TestMyCashListsRecentDeposits -race -v
```

Expected: FAIL — `recent_deposits` is absent, so the length assertion reports 0.

- [ ] **Step 3: Add the query**

Append to `backend/db/queries/ledger.sql`:

```sql
-- name: ListTechnicianDeposits :many
-- The technician's own clearing log. Ordered newest-first and capped by the caller: this is
-- "what have I handed over recently", not an accounting export.
SELECT entries.booking_id,
       entries.amount_paise,
       entries.created_at,
       COALESCE(receivers.name, '') AS received_by_name
FROM ledger_entries AS entries
LEFT JOIN users AS receivers ON receivers.id = entries.actor_user_id
WHERE entries.kind = 'CASH_DEPOSIT'
  AND entries.technician_id = $1
ORDER BY entries.created_at DESC
LIMIT $2;
```

Verify the column names against the `ledger_entries` schema before running — if `technician_id` or `actor_user_id` are named differently, use the real names rather than adding columns:

```bash
cd backend && grep -rn "CREATE TABLE ledger_entries" -A 20 db/migrations/
```

Then `make generate`.

- [ ] **Step 4: Add the service method**

Append to `backend/internal/ledger/service.go`:

```go
// CashDeposit is one clearing: money that left the technician's custody and when.
type CashDeposit struct {
	BookingID      uuid.UUID
	AmountPaise    money.Money
	DepositedAt    time.Time
	ReceivedByName string
}

// depositHistoryLimit caps the technician's clearing log. Ten covers "did this morning's handover
// land" — the question the screen exists to answer — without turning a phone screen into a ledger.
const depositHistoryLimit = 10

// DepositHistoryForTechnician lists recent clearings so an outstanding balance is auditable rather
// than merely asserted.
func (service *Service) DepositHistoryForTechnician(ctx context.Context, technicianID uuid.UUID) ([]CashDeposit, error) {
	queries := sqlcgen.New(service.pool)
	rows, err := queries.ListTechnicianDeposits(ctx, sqlcgen.ListTechnicianDepositsParams{
		TechnicianID: technicianID,
		Limit:        depositHistoryLimit,
	})
	if err != nil {
		return nil, fmt.Errorf("reading deposit history: %w", err)
	}
	deposits := make([]CashDeposit, len(rows))
	for index, row := range rows {
		deposits[index] = CashDeposit{
			BookingID:      row.BookingID,
			AmountPaise:    money.FromPaise(row.AmountPaise),
			DepositedAt:    row.CreatedAt.Time,
			ReceivedByName: row.ReceivedByName,
		}
	}
	return deposits, nil
}
```

- [ ] **Step 5: Extend the handler**

In `backend/internal/httpapi/cash.go`, replace `myCashOutput` and extend `myCash`:

```go
type cashDepositResponse struct {
	BookingID      string    `json:"booking_id"`
	Amount         string    `json:"amount"`
	DepositedAt    time.Time `json:"deposited_at"`
	ReceivedByName string    `json:"received_by_name,omitempty"`
}

type myCashOutput struct {
	Body struct {
		Collected   string `json:"collected"`
		Deposited   string `json:"deposited"`
		Outstanding string `json:"outstanding"`
		// RecentDeposits makes the outstanding figure auditable. Without it a technician cannot
		// distinguish "my handover has not been recorded yet" from "it was never recorded".
		RecentDeposits []cashDepositResponse `json:"recent_deposits"`
	}
}
```

In the handler, after reading the position:

```go
deposits, err := handler.ledger.DepositHistoryForTechnician(ctx, caller.ID)
if err != nil {
	return nil, toHumaError(handler.log, err)
}
out.Body.RecentDeposits = make([]cashDepositResponse, len(deposits))
for index, deposit := range deposits {
	out.Body.RecentDeposits[index] = cashDepositResponse{
		BookingID:      deposit.BookingID.String(),
		Amount:         deposit.AmountPaise.Rupees(),
		DepositedAt:    deposit.DepositedAt,
		ReceivedByName: deposit.ReceivedByName,
	}
}
```

- [ ] **Step 6: Run the test to verify it passes**

```bash
cd backend && go test ./internal/httpapi/ -run TestMyCash -race -v
```

Expected: PASS.

- [ ] **Step 7: Regenerate and gate**

```bash
cd backend && make openapi && make -C . check
cd ../frontend && pnpm api:generate && pnpm turbo typecheck
```

- [ ] **Step 8: Commit**

```bash
git add backend/db/queries backend/internal/ledger backend/internal/httpapi \
        backend/internal/storage/sqlcgen backend/api/openapi.yaml \
        frontend/packages/api-client/src/generated
git commit -m "feat(ledger): return the technician's clearing log with their cash position

Read-only cash is right; read-only and opaque is not. A technician hands over
cash, the balance does not move until an admin clears it, and they have no way
to tell \"not yet recorded\" from \"not recorded at all\" - nor to prove tomorrow
what they already paid.

/me/cash now carries the ten most recent CASH_DEPOSIT entries with their
amounts, timestamps and who received them. The data already existed; this is a
read, not a new ledger."
```

---

## Task 4: Today's jobs keep what was completed today

**Files:**
- Modify: `backend/db/queries/booking.sql` (`ListTechnicianJobs`)
- Test: `backend/internal/httpapi/jobs_test.go`

**Interfaces:**
- Consumes: nothing.
- Produces: `GET /me/jobs` additionally returns bookings whose `COMPLETED` event is dated today in IST. The response shape is unchanged — Task 9 groups by `state` client-side.

- [ ] **Step 1: Write the failing test**

Add to `backend/internal/httpapi/jobs_test.go`:

```go
// The ordinary case this protects: the customer rings back an hour later about the work done this
// morning. If completed jobs vanish the instant they complete, the technician cannot reach the
// address, the notes, or the photos they just took.
func TestMyJobsKeepsJobsCompletedToday(t *testing.T) {
	env := newEnv(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	completedID := env.completedBookingToday(t, technicianID)

	response := env.do(t, http.MethodGet, "/me/jobs", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/jobs = %d, want 200", response.code)
	}
	var body struct {
		Jobs []struct {
			ID    string `json:"id"`
			State string `json:"state"`
		} `json:"jobs"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding jobs: %v", err)
	}
	found := false
	for _, job := range body.Jobs {
		if job.ID == completedID {
			found = true
			if job.State != "COMPLETED" {
				t.Errorf("state = %q, want COMPLETED", job.State)
			}
		}
	}
	if !found {
		t.Errorf("job completed today is missing from /me/jobs; got %d jobs", len(body.Jobs))
	}
}

// Yesterday's work is history, which this slice does not build. The list must not grow without
// bound.
func TestMyJobsDropsJobsCompletedBeforeToday(t *testing.T) {
	env := newEnv(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	staleID := env.completedBookingDaysAgo(t, technicianID, 2)

	response := env.do(t, http.MethodGet, "/me/jobs", "", technicianToken)
	var body struct {
		Jobs []struct {
			ID string `json:"id"`
		} `json:"jobs"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding jobs: %v", err)
	}
	for _, job := range body.Jobs {
		if job.ID == staleID {
			t.Error("a job completed two days ago is still in /me/jobs")
		}
	}
}
```

- [ ] **Step 2: Run to verify failure**

```bash
cd backend && go test ./internal/httpapi/ -run 'TestMyJobs.*Completed' -race -v
```

Expected: the first FAILs (job missing), the second PASSes trivially.

- [ ] **Step 3: Widen the query**

In `backend/db/queries/booking.sql`, change `ListTechnicianJobs`'s state filter. Read the current
`WHERE` clause first, then replace the state predicate with:

```sql
WHERE bookings.technician_id = $1
  AND (
    bookings.state NOT IN ('COMPLETED', 'CANCELLED', 'FAIL')
    OR (
      bookings.state = 'COMPLETED'
      -- IST, not UTC: "today" is the technician's day. At 02:00 IST the UTC date is still
      -- yesterday, and a job completed at 23:30 IST would disappear from the list mid-shift.
      AND (
        SELECT max(events.created_at)
        FROM booking_events AS events
        WHERE events.booking_id = bookings.id AND events.to_state = 'COMPLETED'
      ) AT TIME ZONE 'Asia/Kolkata' >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')
    )
  )
```

Keep the existing `ORDER BY`, but put active work first so a completed job never sits above a live one:

```sql
ORDER BY (bookings.state = 'COMPLETED') ASC, bookings.created_at DESC
```

Run `make generate`.

- [ ] **Step 4: Run to verify both pass**

```bash
cd backend && go test ./internal/httpapi/ -run 'TestMyJobs' -race -v
```

Expected: PASS, all.

- [ ] **Step 5: Full gate and commit**

```bash
cd backend && make -C . check
git add backend/db/queries backend/internal/storage/sqlcgen backend/internal/httpapi
git commit -m "feat(booking): keep today's completed jobs on the technician's list

/me/jobs returned active work only, so a job vanished the instant it was
completed. The ordinary case that breaks: the customer rings back an hour later
about this morning's work and the technician can no longer reach the address,
the notes, or the photos they just took.

Completed-today rows now stay, sorted below active work. \"Today\" is IST, not
UTC - at 02:00 IST the UTC date is still yesterday, and a job completed at
23:30 IST would drop off mid-shift. Anything older is history, which this slice
does not build."
```

---

## Task 5: Device tokens

**Files:**
- Create: `backend/db/migrations/00028_device_tokens.sql`, `backend/db/queries/devicetokens.sql`, `backend/internal/httpapi/devices.go`
- Test: `backend/internal/httpapi/devices_test.go`

**Interfaces:**
- Consumes: Task 1 (a technician session exists to register against).
- Produces: `POST /me/devices {platform, token}` → 204, and `DELETE /me/devices/{token}` → 204. Queries `RegisterDeviceToken`, `ListDeviceTokensForUser(userID) ([]DeviceToken, error)`, `DeleteDeviceToken(token string) error`. Task 6's sender consumes `ListDeviceTokensForUser`; Task 12 calls both endpoints.

- [ ] **Step 1: Write the migration**

Create `backend/db/migrations/00028_device_tokens.sql`:

```sql
-- +goose Up
-- Device tokens for push. One row per (user, device); the token IS the identity of the device, so
-- it is the unique key rather than a (user, platform) pair - reinstalling mints a new token and
-- must not overwrite the working one on the user's other handset.
CREATE TABLE device_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    platform    TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
    token       TEXT NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The send path reads every live token for one user, on every dispatch.
CREATE INDEX device_tokens_user_idx ON device_tokens (user_id);

-- +goose Down
DROP TABLE device_tokens;
```

- [ ] **Step 2: Write the queries**

Create `backend/db/queries/devicetokens.sql`:

```sql
-- name: RegisterDeviceToken :exec
-- Idempotent by token. A device that re-registers (app relaunch, token refresh) updates its owner
-- and touches last_seen_at rather than colliding: the same physical device can change hands
-- between technicians, and the last registration is the truthful one.
INSERT INTO device_tokens (user_id, platform, token)
VALUES ($1, $2, $3)
ON CONFLICT (token) DO UPDATE
  SET user_id = EXCLUDED.user_id,
      platform = EXCLUDED.platform,
      last_seen_at = now();

-- name: ListDeviceTokensForUser :many
SELECT token, platform FROM device_tokens WHERE user_id = $1;

-- name: DeleteDeviceToken :exec
DELETE FROM device_tokens WHERE token = $1;
```

Run migration and codegen:

```bash
cd backend && make migrate && make generate
```

- [ ] **Step 3: Write the failing test**

Create `backend/internal/httpapi/devices_test.go`:

```go
package httpapi_test

import (
	"net/http"
	"testing"
)

func TestRegisterDeviceTokenIsIdempotent(t *testing.T) {
	env := newEnv(t)
	technicianToken := env.technicianToken(t)
	body := `{"platform":"ios","token":"fcm-token-abc"}`

	for attempt := 1; attempt <= 2; attempt++ {
		if response := env.do(t, http.MethodPost, "/me/devices", body, technicianToken); response.code != http.StatusNoContent {
			t.Fatalf("attempt %d: POST /me/devices = %d, want 204", attempt, response.code)
		}
	}

	var rowCount int
	if err := env.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM device_tokens WHERE token = 'fcm-token-abc'`).Scan(&rowCount); err != nil {
		t.Fatalf("counting tokens: %v", err)
	}
	if rowCount != 1 {
		t.Fatalf("device_tokens rows = %d, want 1 after re-registering the same token", rowCount)
	}
}

// Signing out must revoke the device, or the next technician to hold this handset receives the
// previous one's job notifications.
func TestDeleteDeviceTokenRemovesTheRow(t *testing.T) {
	env := newEnv(t)
	technicianToken := env.technicianToken(t)
	env.do(t, http.MethodPost, "/me/devices", `{"platform":"android","token":"fcm-token-xyz"}`, technicianToken)

	if response := env.do(t, http.MethodDelete, "/me/devices/fcm-token-xyz", "", technicianToken); response.code != http.StatusNoContent {
		t.Fatalf("DELETE /me/devices = %d, want 204", response.code)
	}
	var rowCount int
	if err := env.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM device_tokens WHERE token = 'fcm-token-xyz'`).Scan(&rowCount); err != nil {
		t.Fatalf("counting tokens: %v", err)
	}
	if rowCount != 0 {
		t.Fatalf("device_tokens rows = %d, want 0 after delete", rowCount)
	}
}
```

- [ ] **Step 4: Run to verify failure**

```bash
cd backend && go test ./internal/httpapi/ -run TestRegisterDevice -race -v
```

Expected: FAIL with 404.

- [ ] **Step 5: Write the handler**

Create `backend/internal/httpapi/devices.go`:

```go
package httpapi

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
)

// DeviceHandler owns push-token registration.
//
// Not role-gated to TECHNICIAN: the customer app will register tokens too, and a token is scoped to
// the caller's own user id in every case, so there is nothing a customer could reach that is not
// theirs.
type DeviceHandler struct {
	devices *push.Service
	log     *slog.Logger
}

func NewDeviceHandler(devices *push.Service, log *slog.Logger) *DeviceHandler {
	return &DeviceHandler{devices: devices, log: log}
}

func (handler *DeviceHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "registerDevice", Method: http.MethodPost, Path: "/me/devices",
		Summary: "Register this device for push", Tags: []string{"Devices"},
		DefaultStatus: http.StatusNoContent, Security: bearerSecurity(),
	}, handler.register)
	huma.Register(api, huma.Operation{
		OperationID: "unregisterDevice", Method: http.MethodDelete, Path: "/me/devices/{token}",
		Summary: "Stop sending push to this device", Tags: []string{"Devices"},
		DefaultStatus: http.StatusNoContent, Security: bearerSecurity(),
	}, handler.unregister)
}

type registerDeviceInput struct {
	Body struct {
		Platform string `json:"platform" enum:"ios,android,web"`
		Token    string `json:"token" minLength:"1"`
	}
}

func (handler *DeviceHandler) register(ctx context.Context, input *registerDeviceInput) (*struct{}, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if err := handler.devices.Register(ctx, caller.ID, input.Body.Platform, input.Body.Token); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return nil, nil
}

type unregisterDeviceInput struct {
	Token string `path:"token"`
}

func (handler *DeviceHandler) unregister(ctx context.Context, input *unregisterDeviceInput) (*struct{}, error) {
	if _, ok := userFromContext(ctx); !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	// Deleting by token alone is deliberate: the token IS the device, a caller can only know their
	// own, and a sign-out that fails because the row was already reassigned would leave a live
	// token on a handed-over handset.
	if err := handler.devices.Unregister(ctx, input.Token); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return nil, nil
}
```

- [ ] **Step 6: Write the push service skeleton**

Create `backend/internal/push/push.go`:

```go
// Package push owns device tokens and the sending of notifications to them.
//
// It is a CORE: it must not import any consumer. The FCM transport is behind the Sender interface
// so the whole package works, and is testable, with no credentials configured — which matters
// because credentials arrive last.
package push

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// Notification is one message to one device. Deliberately small: title, body, and the booking the
// tap should open.
type Notification struct {
	Title     string
	Body      string
	BookingID uuid.UUID
}

// Sender delivers to one device token. ErrTokenUnregistered tells the caller to forget the token.
type Sender interface {
	Send(ctx context.Context, token string, notification Notification) error
}

// ErrTokenUnregistered means the device is gone — uninstalled, wiped, token rotated. It is not a
// failure to retry; the row should be deleted.
var ErrTokenUnregistered = fmt.Errorf("push: device token is no longer registered")

type Service struct {
	pool   *pgxpool.Pool
	sender Sender
}

func NewService(pool *pgxpool.Pool, sender Sender) *Service {
	return &Service{pool: pool, sender: sender}
}

func (service *Service) Register(ctx context.Context, userID uuid.UUID, platform, token string) error {
	queries := sqlcgen.New(service.pool)
	if err := queries.RegisterDeviceToken(ctx, sqlcgen.RegisterDeviceTokenParams{
		UserID:   userID,
		Platform: platform,
		Token:    token,
	}); err != nil {
		return fmt.Errorf("registering device: %w", err)
	}
	return nil
}

func (service *Service) Unregister(ctx context.Context, token string) error {
	queries := sqlcgen.New(service.pool)
	if err := queries.DeleteDeviceToken(ctx, token); err != nil {
		return fmt.Errorf("unregistering device: %w", err)
	}
	return nil
}
```

Create `backend/internal/push/noop.go`:

```go
package push

import "context"

// NoopSender drops every notification. It is what runs until FCM credentials are configured, and
// what the test harnesses and the spec generator use.
//
// Dropping is correct rather than erroring: an unconfigured push transport must not fail the
// outbox consumer and wedge the dispatch pipeline behind infinite retries.
type NoopSender struct{}

func (NoopSender) Send(context.Context, string, Notification) error { return nil }
```

- [ ] **Step 7: Wire and verify**

In `backend/cmd/api/main.go`:

```go
pushService := push.NewService(pool, push.NoopSender{})
httpapi.NewDeviceHandler(pushService, logger).RegisterHuma(api)
```

```bash
cd backend && go test ./internal/httpapi/ -run TestRegisterDevice -race -v && go test ./internal/httpapi/ -run TestDeleteDevice -race -v
```

Expected: PASS, both.

- [ ] **Step 8: Write `internal/push/CLAUDE.md`**

```markdown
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
```

- [ ] **Step 9: Gate and commit**

```bash
cd backend && make openapi && make -C . check
cd ../frontend && pnpm api:generate && pnpm turbo typecheck
git add backend/db backend/internal/push backend/internal/httpapi backend/cmd/api \
        backend/internal/storage/sqlcgen backend/api/openapi.yaml \
        frontend/packages/api-client/src/generated
git commit -m "feat(push): add device-token registration

Push is about to become the only routine channel by which a technician learns
a job exists, so the device registry lands first.

Registration is keyed on the TOKEN rather than (user, platform): the same
handset can change hands between technicians, and a reinstall mints a new token
that must not clobber a working one on the user's other device.

The Sender interface ships with a NoopSender that DROPS rather than errors, so
the whole path works before FCM credentials exist - an unconfigured transport
must not fail the outbox consumer and wedge dispatch behind infinite retries."
```

---

## Task 6: Push replaces the assignment SMS

**Files:**
- Create: `backend/internal/push/fcm.go`
- Modify: `backend/internal/push/push.go` (`NotifyUser`), `backend/internal/app/consumers.go:76-99`, `backend/internal/config/config.go`
- Test: `backend/internal/push/push_test.go`, `backend/internal/app/consumers_test.go`

**Interfaces:**
- Consumes: Task 5's `Service`, `Sender`, `ErrTokenUnregistered`.
- Produces: `func (service *Service) NotifyUser(ctx context.Context, userID uuid.UUID, notification Notification) error`, and `app.ConsumerDeps.Push *push.Service`. Task 12's client receives the resulting notification payload `{booking_id}`.

- [ ] **Step 1: Write the failing tests**

Create `backend/internal/push/push_test.go`:

```go
package push_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
)

type recordingSender struct {
	sent       []string
	failWith   map[string]error
}

func (sender *recordingSender) Send(_ context.Context, token string, _ push.Notification) error {
	if err, found := sender.failWith[token]; found {
		return err
	}
	sender.sent = append(sender.sent, token)
	return nil
}

// A device that has been wiped or reinstalled reports Unregistered forever. Retrying it would
// fail the consumer on every redelivery, so the row is deleted instead.
func TestNotifyUserDeletesUnregisteredTokens(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "dead-token")
	insertToken(t, pool, userID, "live-token")

	sender := &recordingSender{failWith: map[string]error{"dead-token": push.ErrTokenUnregistered}}
	service := push.NewService(pool, sender)

	if err := service.NotifyUser(t.Context(), userID, push.Notification{Title: "New job"}); err != nil {
		t.Fatalf("NotifyUser: %v", err)
	}

	if len(sender.sent) != 1 || sender.sent[0] != "live-token" {
		t.Errorf("sent = %v, want [live-token]", sender.sent)
	}
	var remaining int
	if err := pool.QueryRow(t.Context(),
		`SELECT count(*) FROM device_tokens WHERE token = 'dead-token'`).Scan(&remaining); err != nil {
		t.Fatalf("counting: %v", err)
	}
	if remaining != 0 {
		t.Error("an unregistered token was not deleted")
	}
}

// One device failing transiently must not silence the technician's other devices.
func TestNotifyUserContinuesAfterOneFailure(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "flaky-token")
	insertToken(t, pool, userID, "good-token")

	sender := &recordingSender{failWith: map[string]error{"flaky-token": errors.New("network")}}
	service := push.NewService(pool, sender)

	err := service.NotifyUser(t.Context(), userID, push.Notification{Title: "New job"})
	if err == nil {
		t.Error("NotifyUser returned nil; a transient failure must surface so the outbox retries")
	}
	if len(sender.sent) != 1 || sender.sent[0] != "good-token" {
		t.Errorf("sent = %v, want [good-token] - the loop must continue past a failure", sender.sent)
	}
}

// A technician with no registered device is not an error. They cannot receive work, which is what
// the app's permission gate exists to prevent, but the consumer must not wedge.
func TestNotifyUserWithNoDevicesSucceeds(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	service := push.NewService(pool, &recordingSender{})

	if err := service.NotifyUser(t.Context(), userID, push.Notification{Title: "New job"}); err != nil {
		t.Errorf("NotifyUser with no devices = %v, want nil", err)
	}
}
```

Add `newTestPool`, `insertUser` and `insertToken` following the testcontainers pattern already used in `internal/ledger` — copy that file's harness rather than inventing a second one:

```bash
cd backend && ls internal/ledger/*_test.go && grep -n "func newTestPool\|testcontainers" internal/ledger/*_test.go | head
```

- [ ] **Step 2: Run to verify failure**

```bash
cd backend && go test ./internal/push/ -race -v
```

Expected: FAIL — `NotifyUser` is undefined.

- [ ] **Step 3: Implement NotifyUser**

Append to `backend/internal/push/push.go`:

```go
// NotifyUser fans a notification out to every device the user has registered.
//
// Three rules, each learned from how push actually fails:
//  1. A token that reports Unregistered is DELETED, not retried. The device is gone; retrying it
//     fails on every outbox redelivery forever.
//  2. One device failing does not stop the others. A technician with a flaky tablet must still
//     get the notification on their phone.
//  3. No devices at all is SUCCESS. It means the technician has not granted permission — which
//     the app's permission gate exists to prevent — and wedging the consumer helps nobody.
func (service *Service) NotifyUser(ctx context.Context, userID uuid.UUID, notification Notification) error {
	queries := sqlcgen.New(service.pool)
	devices, err := queries.ListDeviceTokensForUser(ctx, userID)
	if err != nil {
		return fmt.Errorf("reading device tokens: %w", err)
	}

	var lastErr error
	for _, device := range devices {
		sendErr := service.sender.Send(ctx, device.Token, notification)
		switch {
		case sendErr == nil:
		case errors.Is(sendErr, ErrTokenUnregistered):
			// Best effort: if the delete fails the next send will try again and delete again.
			if deleteErr := queries.DeleteDeviceToken(ctx, device.Token); deleteErr != nil {
				service.logDeleteFailure(device.Token, deleteErr)
			}
		default:
			lastErr = sendErr
		}
	}
	if lastErr != nil {
		return fmt.Errorf("sending push: %w", lastErr)
	}
	return nil
}
```

Add `"errors"` to the imports, and a `logDeleteFailure` that writes through the service's logger (add a `log *slog.Logger` field to `Service` and `NewService`), **never logging the token itself** — it is a bearer credential for a device.

- [ ] **Step 4: Write the FCM sender**

Create `backend/internal/push/fcm.go`:

```go
package push

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

// FCMSender delivers through Firebase Cloud Messaging HTTP v1.
//
// FCM covers BOTH platforms — the Apple Push key is uploaded to Firebase rather than used directly
// — so this is one transport, not two.
type FCMSender struct {
	projectID  string
	httpClient *http.Client
	// accessToken returns a live OAuth2 bearer for the service account. Injected rather than built
	// here so the token source can be swapped and tested without credentials.
	accessToken func(ctx context.Context) (string, error)
}

func NewFCMSender(projectID string, accessToken func(ctx context.Context) (string, error)) *FCMSender {
	return &FCMSender{
		projectID:   projectID,
		accessToken: accessToken,
		httpClient:  &http.Client{Timeout: 10 * time.Second},
	}
}

func (sender *FCMSender) Send(ctx context.Context, token string, notification Notification) error {
	payload := map[string]any{
		"message": map[string]any{
			"token": token,
			"notification": map[string]any{
				"title": notification.Title,
				"body":  notification.Body,
			},
			// The data block is what the app reads on tap to open the right job.
			"data": map[string]string{"booking_id": notification.BookingID.String()},
			"android": map[string]any{"priority": "high"},
			"apns": map[string]any{
				"headers": map[string]string{"apns-priority": "10"},
				"payload": map[string]any{"aps": map[string]any{"sound": "default"}},
			},
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encoding push payload: %w", err)
	}

	bearer, err := sender.accessToken(ctx)
	if err != nil {
		return fmt.Errorf("obtaining FCM credentials: %w", err)
	}

	url := fmt.Sprintf("https://fcm.googleapis.com/v1/projects/%s/messages:send", sender.projectID)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("building push request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+bearer)
	request.Header.Set("Content-Type", "application/json")

	response, err := sender.httpClient.Do(request)
	if err != nil {
		return fmt.Errorf("sending push: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	switch {
	case response.StatusCode == http.StatusOK:
		return nil
	// 404 UNREGISTERED and 403 SenderIdMismatch both mean this token will never work again.
	case response.StatusCode == http.StatusNotFound || response.StatusCode == http.StatusForbidden:
		return ErrTokenUnregistered
	default:
		// The token is NOT included: it is a bearer credential for a device.
		return fmt.Errorf("push: FCM returned %d", response.StatusCode)
	}
}
```

- [ ] **Step 5: Swap the consumer from SMS to push**

In `backend/internal/app/consumers.go`, replace the `topics.BookingAssigned` subscription (lines 76–99) with:

```go
	// THE ASSIGNMENT NOTIFICATION: the technician learns about an auto-assigned job by PUSH — the
	// only routine channel. The SMS this replaced put the per-job message on the DLT critical path
	// and gave the technician a second credential to hold; push does neither.
	//
	// A technician with no registered device receives nothing, silently. That is what the app's
	// hard notification-permission gate exists to prevent, and it cannot be repaired from here.
	dispatcher.Subscribe(topics.BookingAssigned.String(), func(ctx context.Context, event outbox.Event) error {
		if deps.Push == nil {
			return nil // push not configured (tests, spec generation)
		}
		technicianID, err := deps.Ops.TechnicianForBooking(ctx, event.AggregateID)
		if errors.Is(err, ops.ErrNoTechnician) {
			// The booking moved on before we got here. Retrying will not help.
			return nil
		}
		if err != nil {
			return err
		}
		// Idempotent by construction: a redelivery sends the same notification to the same device,
		// and FCM collapses it under the same collapse key. A duplicate banner is a far smaller
		// harm than a missed job, so this deliberately does NOT gate on a first-delivery record.
		return deps.Push.NotifyUser(ctx, technicianID, push.Notification{
			Title:     "New job assigned",
			Body:      "Open the app to see the details.",
			BookingID: event.AggregateID,
		})
	})
```

Add `Push *push.Service` to `ConsumerDeps` and drop `JobLinks`/`JobLinkBaseURL` from the assignment path — **but keep both fields and the `joblink` package**, because `/j/:token` is retained as the ops break-glass.

If `ops.TechnicianForBooking` does not exist, add it as a thin read beside the existing `ops` reads rather than reaching into `booking` from `app`.

- [ ] **Step 6: Add configuration**

In `backend/internal/config/config.go`, add alongside the existing env parsing:

```go
// FCMProjectID is the Firebase project push sends through. EMPTY DISABLES PUSH — the NoopSender
// runs instead, so every environment without credentials still boots and dispatches.
FCMProjectID string // SETHU_FCM_PROJECT_ID
```

In `cmd/api/main.go`, choose the sender and **log loudly** when push is disabled, the same way the dispatch worker announces itself:

```go
var pushSender push.Sender = push.NoopSender{}
if cfg.FCMProjectID != "" {
	pushSender = push.NewFCMSender(cfg.FCMProjectID, googleAccessToken)
} else {
	logger.Warn("push disabled: SETHU_FCM_PROJECT_ID is unset - technicians will NOT be notified of assignments")
}
pushService := push.NewService(pool, pushSender, logger)
```

- [ ] **Step 7: Run the tests to verify they pass**

```bash
cd backend && go test ./internal/push/ ./internal/app/ -race -v
```

Expected: PASS.

- [ ] **Step 8: Update the CLAUDE.md files**

In `backend/internal/app/CLAUDE.md`, replace the `booking.assigned` bullet:

```markdown
  - `booking.assigned` → `Push.NotifyUser` — the technician's assignment notification, and the ONLY
    routine channel by which they learn a job exists. It replaced an SMS + job link, which put the
    per-job message on the DLT critical path and handed the technician a second credential. A
    technician with no registered device receives nothing, silently: the app's hard
    notification-permission gate is what prevents that, and it cannot be repaired here.
```

In `backend/internal/notifications/CLAUDE.md`, note that `SendJobLink` is now called only by the ops break-glass path, not by the assignment consumer.

- [ ] **Step 9: Full gate and commit**

```bash
cd backend && make -C . check
git add backend/internal/push backend/internal/app backend/internal/config \
        backend/internal/ops backend/cmd/api
git commit -m "feat(push): send assignment notifications by push instead of SMS

A technician now learns about a job the way a Rapido rider does. The per-job
SMS is retired: it kept the assignment message on the DLT critical path, and
the link it carried was a second credential the app had to choose between per
request - a path-sniffing interceptor that could attach the wrong token to an
in-flight request and sign the technician out.

Three delivery rules, each from how push actually fails: an Unregistered token
is deleted rather than retried, one failing device does not silence the others,
and a user with no devices is success rather than a wedged consumer.

FCM covers both platforms, so this is one transport. Push is disabled when
SETHU_FCM_PROJECT_ID is unset, and says so loudly at startup.

The /j/:token link and internal/joblink are retained as an ops break-glass for
a broken handset; nothing in the routine flow depends on them."
```

---

## Task 7: Promote the shell into `@sethu/ui-web`

**Files:**
- Create: `packages/ui-web/src/components/{MobileShell,AppBar,ActionBar}.tsx` + `.stories.tsx` + `.test.tsx`
- Modify: `packages/ui-web/src/index.ts`, `apps/customer/src/layouts/*`, every customer screen importing them
- Delete: `apps/customer/src/layouts/{MobileShell,AppBar,ActionBar}.tsx`

**Interfaces:**
- Consumes: nothing.
- Produces: `MobileShellProps{appBar?: ReactNode, children: ReactNode, tabBar?: ReactNode, actionBar?: ReactNode, className?: string}`, `AppBarProps{title: string, showBack?: boolean, backLabel?: string, onBack?: () => void, actions?: ReactNode, className?: string}`, `ActionBarProps{children: ReactNode, caption?: ReactNode, className?: string}`. Tasks 8–13 mount every provider screen in `MobileShell`.

- [ ] **Step 1: Write the failing tests**

Create `packages/ui-web/src/components/MobileShell.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MobileShell } from "./MobileShell";

describe("MobileShell", () => {
  it("renders the tab bar passed as a slot", () => {
    render(
      <MobileShell tabBar={<nav aria-label="Main">tabs</nav>}>
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.getByLabelText("Main")).toBeInTheDocument();
  });

  // The rule that stops a customer wandering out of a half-finished booking, and stops two bars
  // stacking over the home indicator. It is enforced by construction, not by convention.
  it("suppresses the tab bar whenever an action bar is present", () => {
    render(
      <MobileShell tabBar={<nav aria-label="Main">tabs</nav>} actionBar={<button>Confirm</button>}>
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.queryByLabelText("Main")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  it("renders no navigation region when no tab bar is given", () => {
    render(
      <MobileShell>
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});
```

Create `packages/ui-web/src/components/AppBar.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AppBar } from "./AppBar";

describe("AppBar", () => {
  // The package contract forbids importing @sethu/i18n: a component that resolves its own copy
  // cannot be reviewed in Storybook in three locales, which is the whole reason the rule exists.
  it("labels the back button from the backLabel prop", () => {
    render(<AppBar title="Today" showBack backLabel="वापस" onBack={() => {}} />);
    expect(screen.getByRole("button", { name: "वापस" })).toBeInTheDocument();
  });

  it("calls onBack when the back button is pressed", async () => {
    const onBack = vi.fn();
    render(<AppBar title="Today" showBack backLabel="Back" onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("renders no back button on a root screen", () => {
    render(<AppBar title="Today" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
cd frontend && pnpm --filter @sethu/ui-web test
```

Expected: FAIL — the modules do not exist.

- [ ] **Step 3: Create MobileShell with the tab bar as a slot**

Create `packages/ui-web/src/components/MobileShell.tsx` — the customer version, with `TabBar` replaced by a slot:

```tsx
import type { ReactNode } from "react";

import { cn } from "../lib/cn";

export interface MobileShellProps {
  /** The top bar. Omitted on a screen that owns its own header art. */
  appBar?: ReactNode;
  children: ReactNode;
  /**
   * The bottom navigation, as a SLOT rather than a component.
   *
   * WHY A SLOT. The customer's TabBar reads that app's own route table, which has no business in a
   * shared package — and the provider app has no tabs at all. Taking the bar as a node lets each
   * app own its navigation while this package owns the frame and the one rule below.
   */
  tabBar?: ReactNode;
  /** The sticky decision bar. Mutually exclusive with the tabs by construction, not by convention. */
  actionBar?: ReactNode;
  className?: string;
}

/**
 * The frame every mobile screen mounts into: fixed chrome top and bottom, one scrolling region
 * between them.
 *
 * WHY THE SCROLL REGION IS HERE and not on <body>: with a sticky bottom bar, body-level scrolling
 * lets iOS rubber-band the whole page and drag the action bar off-screen mid-gesture — the user
 * reaches for Confirm and it is not where it was. Constraining the scroll to `<main>` keeps the
 * chrome pinned to the viewport.
 *
 * `min-h-0` on the main is what makes that work at all: a flex child defaults to `min-height: auto`,
 * which refuses to shrink below its content, so the region grows instead of scrolling and pushes the
 * bars off the bottom of the screen.
 */
export function MobileShell({ appBar, children, tabBar, actionBar, className }: MobileShellProps) {
  return (
    <div
      className={cn("flex h-full flex-col bg-canvas", className)}
      style={{ paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}
    >
      {appBar}

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</main>

      {actionBar}
      {/* An action bar means the screen is mid-flow, so navigation is deliberately not offered. */}
      {actionBar ? null : tabBar}
    </div>
  );
}
```

- [ ] **Step 4: Create AppBar with text as props**

Copy `apps/customer/src/layouts/AppBar.tsx` to `packages/ui-web/src/components/AppBar.tsx` with three changes: drop the `@sethu/i18n` import, drop `useNavigate`, and take `backLabel`:

```tsx
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";

import { cn } from "../lib/cn";

export interface AppBarProps {
  title: string;
  /** Shows a back affordance. Omit on a tab root, where there is nowhere to go back to. */
  showBack?: boolean;
  /**
   * Accessible name for the back button. REQUIRED when showBack is set.
   *
   * It is a prop rather than a translation lookup because this package must not import
   * @sethu/i18n — a component that resolves its own copy cannot be reviewed in Storybook across
   * three locales, which is what the locale toolbar exists for.
   */
  backLabel?: string;
  /** Where back goes. The app owns navigation; this package owns the frame. */
  onBack?: () => void;
  /** Trailing slot — a help link, a step count, an availability switch. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The top bar. Reads `--safe-top` so its content clears the notch.
 *
 * The 44px back button is the floor for a touch target, not a style choice: this is the control
 * someone reaches for one-handed while holding a phone in the other hand.
 */
export function AppBar({ title, showBack = false, backLabel, onBack, actions, className }: AppBarProps) {
  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex shrink-0 items-center gap-1 border-b border-border bg-surface px-2",
        className,
      )}
      style={{ paddingTop: "var(--safe-top)" }}
    >
      <div className="flex h-14 w-full items-center gap-1">
        {showBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
        ) : (
          <span className="w-2" />
        )}

        {/* truncate, not wrap: a two-line bar shifts every screen below it by 20px. */}
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</h1>

        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
    </header>
  );
}
```

Copy `ActionBar.tsx` verbatim, changing only the `cn` import to `../lib/cn` — it has no i18n dependency.

- [ ] **Step 5: Write the stories**

Each of the three needs a `.stories.tsx` per the package contract. `MobileShell.stories.tsx` must cover: appBar only, appBar + tabBar, appBar + actionBar (proving the tabs vanish), and long scrolling content (proving the chrome stays pinned).

- [ ] **Step 6: Export from the barrel**

Add to `packages/ui-web/src/index.ts`, in a new section:

```ts
// Mobile chrome — the frame the customer and provider apps mount into.
export { MobileShell, type MobileShellProps } from "./components/MobileShell";
export { AppBar, type AppBarProps } from "./components/AppBar";
export { ActionBar, type ActionBarProps } from "./components/ActionBar";
```

- [ ] **Step 7: Rewire the customer app**

Delete `apps/customer/src/layouts/{MobileShell,AppBar,ActionBar}.tsx`. Keep `TabBar.tsx` where it is. Update every import:

```bash
cd frontend && grep -rln "from \"\.\./layouts\|from \"\.\./\.\./layouts" apps/customer/src
```

Each customer screen that used `showTabs` now passes the component:

```tsx
// Before: <MobileShell appBar={…} showTabs>
// After:
<MobileShell appBar={<AppBar title={t("home.title")} />} tabBar={<TabBar />}>
```

Each screen using `showBack` now supplies both the label and the handler:

```tsx
const navigate = useNavigate();
// …
<AppBar title={t("detail.title")} showBack backLabel={t("actions.back")} onBack={() => void navigate(-1)} />
```

- [ ] **Step 8: Run the tests and the full frontend gate**

```bash
cd frontend && pnpm --filter @sethu/ui-web test && \
  pnpm turbo build && pnpm turbo typecheck && pnpm lint && pnpm format:check && pnpm i18n:check
```

Expected: PASS throughout.

- [ ] **Step 8b: Make the bottom chrome platform-adaptive**

The shell is being rebuilt here, so the platform work lands with it rather than touching it twice.

`stampPlatform()` from `@sethu/core` already writes a platform marker; the shell reads it to pick its bottom treatment. Two behaviours, one component:

- **iOS** — the bottom bar sits above the home indicator via `--safe-bottom`, with a translucent
  surface so content scrolling under it reads as depth rather than as a gap.
- **Android** — edge-to-edge, with the bar clearing the **gesture area**. This app already got this
  wrong once: commit `79ab116` fixed it in the admin console. That fix must become shell behaviour
  here rather than staying app-local, or the next app repeats it.

The `--safe-*` custom properties stay the single mechanism — no `env(safe-area-inset-*)` scattered
through components, and no bare `header`/`nav` element rules, which was the trap `apps/customer`
recorded in its rule 2.

Add a Storybook story per platform so the difference is reviewable without a device.

- [ ] **Step 9: Update the CLAUDE.md files**

`packages/ui-web/CLAUDE.md` — add the three components and the platform-adaptive bottom rule. `apps/customer/CLAUDE.md` — amend rule 4 to say the shell now lives in `@sethu/ui-web` and `TabBar` stays local because it reads the app's route table; note that `MobileShell` takes it as a slot.

- [ ] **Step 10: Commit**

```bash
git add frontend/packages/ui-web frontend/apps/customer
git commit -m "refactor(ui-web): promote the mobile shell with the tab bar as a slot

The provider app needs this chrome and apps cannot import apps. These were
described as already props-only; they were not. AppBar and TabBar both imported
@sethu/i18n, which the package contract forbids outright - a component that
resolves its own copy cannot be reviewed in Storybook across three locales.
AppBar now takes backLabel and onBack as props.

TabBar STAYS in apps/customer, because it reads that app's own route table and
the provider app has no tabs. MobileShell takes the bar as a ReactNode slot
instead, which removes the dependency rather than relocating it, and keeps the
rule that tabs and an action bar are mutually exclusive by construction."
```

---

## Task 8: Provider app skeleton and session sign-in

**Files:**
- Modify: `apps/provider/src/main.tsx`, `apps/provider/src/App.tsx`
- Create: `apps/provider/src/routes/routes.constants.ts`, `routes/RequireSession.tsx`, `apps/provider/src/features/auth/*`, `apps/provider/.storybook/*`, `apps/provider/src/components/states/*`, `apps/provider/src/lib/errorCopy.ts`
- Test: `apps/provider/src/features/auth/auth.api.map.test.ts`

**Interfaces:**
- Consumes: Task 1's `audience` field; Task 7's `MobileShell`/`AppBar`/`ActionBar`.
- Produces: `PROVIDER_ROUTES` (`{signIn: "/sign-in", today: "/", job: (bookingId: string) => string, account: "/account", notificationsRequired: "/notifications-required", jobLink: "/j/:token"}`), `useSession()` from `apps/provider/src/features/auth/session.store.ts` exposing `{token, technicianId, signIn, signOut}`. Tasks 9–13 route through `RequireSession`.

- [ ] **Step 1: Write the failing test**

Create `apps/provider/src/features/auth/auth.api.map.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { toSession } from "./auth.api.map";

describe("toSession", () => {
  // huma runs with FieldsOptionalByDefault, so EVERY generated field is optional - including the
  // token and the role. A session built from a half-present response would fail later, somewhere
  // unrelated, as a mystery 401.
  it("returns null when the token is missing", () => {
    expect(toSession({ user: { id: "u1", role: "TECHNICIAN" } })).toBeNull();
  });

  it("returns null when the user id is missing", () => {
    expect(toSession({ token: "jwt", user: { role: "TECHNICIAN" } })).toBeNull();
  });

  // Defence in depth behind the backend's audience rule: it catches a correctly-provisioned
  // CUSTOMER opening the technician app, which is a support call rather than an attack.
  it("refuses a non-technician role", () => {
    expect(toSession({ token: "jwt", user: { id: "u1", role: "CUSTOMER" } })).toBeNull();
  });

  it("maps a complete technician response", () => {
    expect(toSession({ token: "jwt", user: { id: "u1", role: "TECHNICIAN", name: "Asha" } })).toEqual({
      token: "jwt",
      technicianId: "u1",
      name: "Asha",
    });
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
cd frontend && pnpm --filter provider test
```

Expected: FAIL — the module does not exist.

- [ ] **Step 3: Write the route table**

Create `apps/provider/src/routes/routes.constants.ts`:

```ts
/**
 * The ONLY place a provider URL is written.
 *
 * No TABS export, unlike the customer app: a technician does three to six jobs a day and is
 * usually mid-job, so a permanent 56px strip spent on two screens they open once a day is the
 * wrong trade.
 */
export const PROVIDER_ROUTES = {
  signIn: "/sign-in",
  today: "/",
  job: (bookingId: string) => `/jobs/${bookingId}`,
  jobPattern: "/jobs/:bookingId",
  account: "/account",
  notificationsRequired: "/notifications-required",
  /** Retained as an ops break-glass for a broken handset. Not part of the routine flow. */
  jobLink: "/j/:token",
} as const;
```

- [ ] **Step 4: Write the session store**

Create `apps/provider/src/features/auth/session.store.ts` using zustand with the `@sethu/core` storage adapter, matching how `apps/customer` persists its session:

```bash
cd frontend && cat apps/customer/src/features/auth/session.store.ts
```

Mirror it exactly, changing only the storage key to `sethu.provider.session`. **A different key is required** — customer and provider builds can share a WebView origin in development, and one overwriting the other's token is a 403 that looks like a backend bug.

- [ ] **Step 5: Replace the boot**

Rewrite `apps/provider/src/main.tsx`:

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@sethu/api-client";
import { stampPlatform } from "@sethu/core";
import { initI18n, detectBrowserLanguage } from "@sethu/i18n";

import App from "./App";
import { createProviderQueryClient } from "./lib/queryClient";
import { useSession } from "./features/auth/session.store";
import "./index.css";

stampPlatform();

// ONE CREDENTIAL. Slice 1 read the token from the URL because the SMS link was the entire
// credential; push replaced that link, so there is now exactly one token and no path-sniffing.
//
// That is not a simplification for its own sake. A getToken() that inspected location.pathname
// raced with in-flight requests: this interceptor is MODULE-LEVEL and TanStack Query does not
// cancel background refetches on navigation, so a request dispatched just before a route change
// could have its token resolved after it - attaching a job token to /me/jobs, 401ing, and signing
// the technician out by an unrelated navigation.
configureApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? "http://localhost:8090",
  getToken: () => useSession.getState().token,
  // A 401 clears the session and lands on sign-in. It does NOT clear it for the break-glass job
  // link, which carries no session to clear.
  onUnauthorized: () => useSession.getState().signOut(),
});

initI18n(detectBrowserLanguage());

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("index.html is missing the #root mount point.");

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={createProviderQueryClient()}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
```

- [ ] **Step 6: Write the sign-in feature**

Create `auth.types.ts`, `auth.api.map.ts` (holding `toSession`), `auth.api.ts`, `SignInBody.tsx` (props-only, reusing `OtpInput` from `@sethu/ui-web`), `SignInScreen.tsx`, and `SignInBody.stories.tsx` covering: phone entry, OTP entry, invalid code, rate-limited, and submitting.

`auth.api.ts` sends the audience:

```ts
// AUDIENCE TECHNICIAN: find-only on the backend. An unknown phone is refused and no account is
// created, so a technician who mistypes a digit gets a clean refusal rather than a junk customer
// account and an empty app.
const response = await verifyOtp({ body: { phone, code, audience: "technician" } });
```

- [ ] **Step 7: Write the route table and guard**

`RequireSession.tsx` redirects to `PROVIDER_ROUTES.signIn` carrying `state.from`, mirroring the customer app's `RequireAuth`.

- [ ] **Step 8: Add Storybook**

Copy `apps/customer/.storybook/` wholesale. Both traps apply: `main.ts` **must** repeat `define: { __APP_VERSION__ }` from `vite.config.ts`, and `.storybook` **must** be in `tsconfig.json`'s `include`.

- [ ] **Step 9: Add i18n keys**

Create the `provider` namespace with **en + hi + te** for every string added. Register the namespace in `@sethu/i18n`.

- [ ] **Step 10: Run tests and the gate**

```bash
cd frontend && pnpm --filter provider test && \
  pnpm turbo build && pnpm turbo typecheck && pnpm lint && pnpm format:check && pnpm i18n:check && \
  pnpm --filter provider build-storybook
```

- [ ] **Step 11: Commit**

```bash
git add frontend/apps/provider frontend/packages/i18n
git commit -m "feat(provider): add session sign-in and the app skeleton

The technician logs in once with phone and OTP and stays logged in, rather than
holding a per-job SMS link. Sign-in sends audience=technician, so an unknown
phone is refused and no account is written.

getToken now reads one credential from the session store instead of sniffing
location.pathname. The path-sniffing version raced with in-flight requests: the
interceptor is module-level and TanStack Query does not cancel background
refetches on navigation, so a request dispatched just before a route change
could attach a job token to /me/jobs, 401, and sign the technician out through
an unrelated navigation.

The session key is provider-specific: customer and provider builds can share a
WebView origin in development, and one overwriting the other is a 403 that
reads like a backend bug."
```

---

## Task 9: Today's jobs

**Files:**
- Create: `apps/provider/src/features/today/{today.types.ts,today.api.map.ts,today.api.ts,today.constants.ts,today.fixtures.ts,useToday.ts,TodayBody.tsx,TodaySkeleton.tsx,TodayEmpty.tsx,TodayScreen.tsx,TodayBody.stories.tsx,CLAUDE.md}`
- Test: `apps/provider/src/features/today/today.api.map.test.ts`

**Interfaces:**
- Consumes: Task 4's widened `/me/jobs`; Task 7's shell.
- Produces: `TodayJob{id, state: BookingState, serviceName, addressLine, customerName, scheduledLabel, isCompleted}` and `splitJobs(jobs: TodayJob[]) => {active: TodayJob[], completed: TodayJob[]}`. Task 13 links each row to `PROVIDER_ROUTES.job(id)`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";

import { splitJobs, toTodayJob } from "./today.api.map";

describe("toTodayJob", () => {
  // Every generated field is optional. A row we cannot identify is a row the technician cannot
  // open, and it reads as broken rather than absent.
  it("drops a job with no id", () => {
    expect(toTodayJob({ state: "ASSIGNED", service_name: "AC service" })).toBeNull();
  });

  it("drops a job with an unrecognised state", () => {
    expect(toTodayJob({ id: "b1", state: "NOT_A_STATE" })).toBeNull();
  });

  it("marks a completed job", () => {
    const job = toTodayJob({ id: "b1", state: "COMPLETED", service_name: "AC service" });
    expect(job?.isCompleted).toBe(true);
  });
});

describe("splitJobs", () => {
  // Completed work sits below active work and never above it: a technician glancing at the screen
  // mid-shift must see what is live first.
  it("separates active from completed, preserving order within each group", () => {
    const result = splitJobs([
      { id: "a", isCompleted: false } as never,
      { id: "b", isCompleted: true } as never,
      { id: "c", isCompleted: false } as never,
    ]);
    expect(result.active.map((job) => job.id)).toEqual(["a", "c"]);
    expect(result.completed.map((job) => job.id)).toEqual(["b"]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
cd frontend && pnpm --filter provider test today
```

Expected: FAIL — module not found.

- [ ] **Step 3: Write the types, mappers and hook**

Mirror `apps/customer/src/features/catalog/` exactly in shape: post-mapper types with every field required, pure mappers that DROP unusable records, query keys in `.constants.ts`, and post-mapper fixtures imported by stories only. Use `parseBookingState` from `@sethu/domain` — never a raw string comparison.

- [ ] **Step 4: Write the body and its states**

`TodayBody.tsx` is props-only and ≤150 lines. `TodaySkeleton.tsx` and `TodayEmpty.tsx` are standalone components, which is what lets the stories drive them without a transport.

The empty state must distinguish two cases, because they need opposite actions: **offline** ("You are offline — go online to receive jobs") versus **online with no work** ("No jobs yet — you will be notified"). One generic "no jobs" leaves an offline technician waiting for work that will never arrive.

- [ ] **Step 5: Write ~8 stories**

Loading · empty-offline · empty-online · one active job · several active · active + completed-today · completed-only · long service and address names proving the clamp.

- [ ] **Step 6: Run tests and gate**

```bash
cd frontend && pnpm --filter provider test && pnpm turbo typecheck && pnpm lint && pnpm i18n:check
```

- [ ] **Step 7: Write `today/CLAUDE.md` and commit**

```bash
git add frontend/apps/provider
git commit -m "feat(provider): add today's jobs

Active work first, then anything completed today. The empty state distinguishes
offline from online-with-no-work because they need opposite actions: a generic
\"no jobs\" leaves an offline technician waiting for work that cannot arrive."
```

---

## Task 10: Availability and location while online

**Files:**
- Create: `apps/provider/src/features/availability/{availability.api.ts,availability.constants.ts,useAvailability.ts,useOnlineLocation.ts,AvailabilitySwitch.tsx,AvailabilitySwitch.stories.tsx,CLAUDE.md}`
- Test: `apps/provider/src/features/availability/useOnlineLocation.test.ts`
- Modify: `apps/provider/package.json` (add `@capacitor/geolocation`)

**Interfaces:**
- Consumes: Task 2's `GET /me/profile`; Task 12's `usePushPermission()`.
- Produces: `useAvailability()` → `{online, standing, isPending, setOnline(next: boolean)}`, and the pure `shouldTrackLocation(online: boolean, appActive: boolean, permission: "granted" | "denied" | "prompt") => boolean`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";

import { shouldTrackLocation } from "./useOnlineLocation";

describe("shouldTrackLocation", () => {
  // THE CORRECTION THAT MAKES THIS FEATURE WORK AT ALL. The population dispatch ranks is the IDLE
  // ONLINE technician - someone waiting, with no job. Tying updates to "a job is active" would
  // leave last_lat/last_lng stale for exactly the technicians being ranked, and it would fail
  // silently: the plugin ships, the prompt appears, and dispatch still ranks on nothing.
  it("tracks while online and foregrounded", () => {
    expect(shouldTrackLocation(true, true, "granted")).toBe(true);
  });

  it("does not track while offline", () => {
    expect(shouldTrackLocation(false, true, "granted")).toBe(false);
  });

  // Foreground only. Background location needs store review justification on both platforms,
  // drains battery, and means continuously tracking a salaried employee through their shift.
  it("does not track while backgrounded", () => {
    expect(shouldTrackLocation(true, false, "granted")).toBe(false);
  });

  // Degrades honestly: no fix, no ranking signal, exactly today's behaviour.
  it("does not track without permission", () => {
    expect(shouldTrackLocation(true, true, "denied")).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify failure, then implement**

```bash
cd frontend && pnpm --filter provider test shouldTrackLocation
```

```ts
/**
 * Whether to hold a location watch right now.
 *
 * Pure, so the rule is testable without a plugin — and so the trigger is stated in one place
 * rather than implied by an effect's dependency array.
 */
export function shouldTrackLocation(
  online: boolean,
  appActive: boolean,
  permission: "granted" | "denied" | "prompt",
): boolean {
  return online && appActive && permission === "granted";
}
```

- [ ] **Step 3: Add the plugin and the watch**

```bash
cd frontend && pnpm --filter provider add @capacitor/geolocation
```

`useOnlineLocation.ts` starts a `watchPosition` when `shouldTrackLocation` is true and clears it otherwise, POSTing to `/me/location`. Throttle to at most one write per 60 seconds — dispatch ranks on approximate proximity, and a write per GPS tick is battery and database load for no ranking benefit.

- [ ] **Step 4: Write the switch**

`AvailabilitySwitch.tsx` sits in the app bar. It is **disabled with an explanation when push permission is missing**, and tapping it routes to `PROVIDER_ROUTES.notificationsRequired`:

```tsx
// Going online without a way to be told is worse than being offline: the technician sits
// available all day and wonders why the phone is quiet. The switch refuses rather than pretends.
```

Optimistic update with rollback on failure, and a toast keyed off `error.code` via `lib/errorCopy.ts` — never `error.message`, which carries English HTTP status text into a Hindi screen.

- [ ] **Step 5: Stories, tests, gate, CLAUDE.md, commit**

```bash
git add frontend/apps/provider
git commit -m "feat(provider): add the availability switch and online location

Location updates fire while ONLINE and foregrounded, not while a job is active.
The population dispatch ranks is the idle online technician; tying updates to an
active job would leave last_lat/last_lng stale for exactly those technicians and
fail silently - the plugin ships, the prompt appears, and dispatch still ranks
on nothing.

The switch refuses to go online without notification permission, because being
available with no way to be told is worse than being offline."
```

---

## Task 11: Account, cash and the clearing log

**Files:**
- Create: `apps/provider/src/features/account/{account.types.ts,account.api.map.ts,account.api.ts,account.constants.ts,account.fixtures.ts,useAccount.ts,AccountBody.tsx,CashCard.tsx,ClearingLog.tsx,AccountScreen.tsx,AccountBody.stories.tsx,CLAUDE.md}`
- Test: `apps/provider/src/features/account/account.api.map.test.ts`

**Interfaces:**
- Consumes: Task 2's `/me/profile`, Task 3's `/me/cash` with `recent_deposits`.
- Produces: `CashPosition{outstandingLabel, collectedLabel, depositedLabel, deposits: CashDeposit[]}` where each `CashDeposit{bookingId, amountLabel, depositedAt, receivedByName}`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";

import { toCashPosition } from "./account.api.map";

describe("toCashPosition", () => {
  // THE SLICE 1 BUG THIS EXISTS TO PREVENT. paiseToRupeeString is the SEND format ("599.00", no
  // symbol); it was used for DISPLAY on four screens and no gate caught it. These money strings
  // arrive pre-formatted from the server and go through formatRupeeString for display.
  it("formats every money field with the rupee symbol", () => {
    const position = toCashPosition({ collected: "1200.00", deposited: "800.00", outstanding: "400.00" });
    expect(position.outstandingLabel).toContain("₹");
    expect(position.collectedLabel).toContain("₹");
    expect(position.depositedLabel).toContain("₹");
  });

  it("treats absent money fields as zero rather than blank", () => {
    const position = toCashPosition({});
    expect(position.outstandingLabel).toContain("0");
  });

  // A clearing with no timestamp proves nothing, which is the entire point of the log.
  it("drops a deposit with no timestamp", () => {
    const position = toCashPosition({
      recent_deposits: [{ booking_id: "b1", amount: "500.00" }],
    });
    expect(position.deposits).toHaveLength(0);
  });

  it("maps a complete deposit", () => {
    const position = toCashPosition({
      recent_deposits: [
        { booking_id: "b1", amount: "500.00", deposited_at: "2026-07-31T09:00:00Z", received_by_name: "Ravi" },
      ],
    });
    expect(position.deposits[0]?.receivedByName).toBe("Ravi");
    expect(position.deposits[0]?.amountLabel).toContain("₹");
  });
});
```

- [ ] **Step 2: Run to verify failure, then implement the mappers**

Use `formatRupeeString` from `@sethu/domain` for every money value. **Never** render `paiseToRupeeString` output directly.

- [ ] **Step 3: Build the screen**

`CashCard.tsx` shows the outstanding balance with **no deposit action** — clearing goes through the admin deposit-on-behalf path, so every clearing has an accountable second party. State that in the component's comment, since the missing button will otherwise read as an oversight.

`ClearingLog.tsx` lists recent deposits with amount, date and receiver. Its empty state says "No handovers recorded yet", **not** "no data" — the distinction between "nothing handed over" and "the screen is broken" is the whole reason the log exists.

`AccountBody.tsx` composes: standing banner (when not ACTIVE), availability, cash, clearing log, language switcher, sign out, build stamp. Sign out **calls `DELETE /me/devices/{token}` before clearing the session**, or the next technician to hold this handset receives the previous one's job notifications.

- [ ] **Step 4: Stories** — active · suspended · blocked · cash with deposits · cash with none · loading · error.

- [ ] **Step 5: Gate, CLAUDE.md, commit**

```bash
git add frontend/apps/provider
git commit -m "feat(provider): add the account screen with cash and its clearing log

The balance is read-only - clearing runs through the admin deposit-on-behalf
path so every handover has an accountable second party - but it is no longer
opaque: recent clearings show amount, date and receiver, so a technician can
tell \"not yet recorded\" from \"never recorded\" and prove tomorrow what they
already paid.

Signing out unregisters the device first. Otherwise the next technician to hold
this handset receives the previous one's job notifications."
```

---

## Task 12: Push permission gate and token registration

**Files:**
- Create: `apps/provider/src/features/push/{push.api.ts,usePushPermission.ts,PushRequiredScreen.tsx,PushRequiredScreen.stories.tsx,CLAUDE.md}`
- Modify: `apps/provider/package.json`, `apps/provider/src/App.tsx`
- Test: `apps/provider/src/features/push/usePushPermission.test.ts`

**Interfaces:**
- Consumes: Task 5's `POST /me/devices` and `DELETE /me/devices/{token}`.
- Produces: `usePushPermission()` → `{status: "granted" | "denied" | "prompt", request(): Promise<void>, isBlocking: boolean}`.

- [ ] **Step 1: Add the plugin**

```bash
cd frontend && pnpm --filter provider add @capacitor/push-notifications
```

- [ ] **Step 2: Write the failing test**

```ts
import { describe, expect, it } from "vitest";

import { isBlockingPermission } from "./usePushPermission";

describe("isBlockingPermission", () => {
  // Push is the ONLY routine channel by which work arrives. A technician who declined the prompt
  // is invisible with no symptom - they sit online all day and wonder why the phone is quiet. So
  // the app blocks rather than degrading.
  it("blocks when permission is denied", () => {
    expect(isBlockingPermission("denied")).toBe(true);
  });

  it("blocks when permission has never been asked for", () => {
    expect(isBlockingPermission("prompt")).toBe(true);
  });

  it("does not block when granted", () => {
    expect(isBlockingPermission("granted")).toBe(false);
  });
});
```

- [ ] **Step 3: Implement the hook**

Registers a `registration` listener that POSTs the token to `/me/devices`, and a `pushNotificationActionPerformed` listener that navigates to `PROVIDER_ROUTES.job(booking_id)` from the payload's data block. **Re-checks permission on app resume**, because it can be revoked in Settings while the app is backgrounded.

- [ ] **Step 4: Build the blocking screen**

`PushRequiredScreen.tsx` explains what notifications are for **before** triggering the OS prompt — a prompt with no context is the one people decline. When already denied, it deep-links to Settings via `@capacitor/app`, since a declined iOS prompt cannot be re-shown in-app.

- [ ] **Step 5: Wire the gate**

In `App.tsx`, a signed-in technician whose permission is blocking is redirected to `PROVIDER_ROUTES.notificationsRequired` from every route except sign-in and the break-glass job link.

- [ ] **Step 6: Gate, stories, CLAUDE.md, commit**

```bash
git add frontend/apps/provider
git commit -m "feat(provider): require notification permission before going online

Push is the only routine channel by which a technician learns work exists, so a
declined prompt makes them invisible to dispatch with no symptom - available all
day, wondering why the phone is quiet.

The app therefore blocks rather than degrading: it explains what notifications
are for before the OS prompt, deep-links to Settings once denied (a declined iOS
prompt cannot be re-shown in-app), and re-checks on resume because permission
changes outside the app."
```

---

## Task 13: Move the job screen onto the session

**Files:**
- Modify: `apps/provider/src/features/job/{job.api.ts,JobScreen.tsx,JobBody.tsx}`, `apps/provider/src/lib/jobToken.ts`
- Test: `apps/provider/src/features/job/job.api.map.test.ts`

**Interfaces:**
- Consumes: Task 8's session, Task 9's `PROVIDER_ROUTES.job`.
- Produces: `JobScreen` mounted at both `/jobs/:bookingId` (session) and `/j/:token` (break-glass), reading the booking id from params in the first case.

- [ ] **Step 1: Write the failing test** for the mapper that turns `BookingResponse` into the job view model, asserting that **every action button comes from `allowed_actions`** and never from a client-side state machine:

```ts
it("offers only the actions the server allows", () => {
  const job = toJob({ id: "b1", state: "ASSIGNED", allowed_actions: ["DEPART"] });
  expect(job?.allowedActions).toEqual(["DEPART"]);
});

it("offers no actions when the server sends none", () => {
  const job = toJob({ id: "b1", state: "COMPLETED" });
  expect(job?.allowedActions).toEqual([]);
});
```

- [ ] **Step 2: Point the screen at the session**

`JobScreen` reads `bookingId` from route params and calls `getBooking`. The `/j/:token` route keeps calling `/jobs/link`. `jobToken.ts` stays, but its comment is updated: it now serves only the break-glass route, and **nothing sniffs the path to choose a credential**.

- [ ] **Step 3: Verify ESCALATE is still present** — it is non-negotiable and was in slice 1.

- [ ] **Step 4: Gate and commit**

```bash
git add frontend/apps/provider
git commit -m "feat(provider): open jobs from the session rather than a link token

The job screen now mounts at /jobs/:bookingId for a signed-in technician. The
/j/:token route stays as an ops break-glass for a broken handset, but nothing in
the routine flow depends on it and no code sniffs the path to choose which
credential to send."
```

---

## Task 14: Native configuration and the device pass

**Files:**
- Modify: `apps/provider/capacitor.config.ts`, `apps/provider/ios/*`, `apps/provider/android/*`
- Create: `apps/provider/public/_redirects` (already exists — verify), `docs/deployment/gcp.md`

**BLOCKED ON THE USER** for the final step. Everything up to Step 4 can be completed without credentials.

- [ ] **Step 1: Sync the web build into the native projects**

```bash
cd frontend && pnpm --filter provider build && pnpm --filter provider exec cap sync
```

- [ ] **Step 2: Accessibility and polish sweep**

44px targets, focus rings, `aria-live` on the availability switch, `prefers-reduced-motion`, offline blocking, and a bundle check against admin's 146 KB gzip precedent.

- [ ] **Step 3: Write `docs/deployment/gcp.md`**

Record §9 of the spec as runnable configuration: Firebase Hosting for the SPAs with the `/j/*` rewrite, Cloud Run for the API, and **the two-service split** — API autoscaling with `SETHU_DISPATCH_ENABLED=false`, worker pinned at min = max = 1 with it true, both from the same image. Note `min-instances=1` on the API to avoid a cold start landing on a customer.

- [ ] **Step 4: Commit everything that does not need credentials**

```bash
git add frontend/apps/provider docs/deployment
git commit -m "chore(provider): sync native projects and record the GCP deployment"
```

- [ ] **Step 5: BLOCKED — ask the user for the push credentials**

Required, and unobtainable without them:
- **Apple Push Notification key**: the `.p8` file, its key id, and the team id → uploaded to Firebase Cloud Messaging.
- **Firebase project** → `google-services.json` into `apps/provider/android/app/`, and `GoogleService-Info.plist` into `apps/provider/ios/App/App/`.
- `SETHU_FCM_PROJECT_ID` set in the API environment.

- [ ] **Step 6: Device verification — the exit criteria**

**This cannot be done on a simulator.** iOS simulators do not receive remote push, so a physical device is required.

Walk the exit criteria end to end: install → sign in → grant permission → go online → have dispatch assign a job → **receive the push** → tap it and land on the right job → depart, arrive, photos, OTP, complete → see the cash and the clearing log → go offline. Then confirm a technician who **denies** permission cannot go online and is told why.

---

## Task 15: Native platform behaviour

**Executes after Task 13 and before Task 14** — these behaviours attach to screens, so the screens must exist. Numbered last; sequenced here.

**Files:**
- Create: `packages/core/src/native/{useBackButton.ts,haptics.ts,statusBar.ts,keyboard.ts}`, `packages/core/src/native/CLAUDE.md`
- Modify: `apps/provider/src/main.tsx`, `apps/customer/src/main.tsx`, `packages/ui-web/src/components/Sheet.tsx`
- Test: `packages/core/src/native/useBackButton.test.ts`

**Interfaces:**
- Consumes: Task 7's shell, Task 8's routes.
- Produces: `useBackButton(handler: () => boolean)` (return `true` if handled, `false` to let the app exit), `tapFeedback(kind: "light" | "success" | "warning")`, `syncStatusBar(theme: "light" | "dark")`.

- [ ] **Step 1: Write the failing test for the back-button stack**

```ts
import { describe, expect, it } from "vitest";

import { createBackHandlerStack } from "./useBackButton";

describe("createBackHandlerStack", () => {
  // Android's back button is the single most-noticed native behaviour. Unhandled, it exits the app
  // from any screen - so a technician mid-job taps back to close a sheet and loses the whole app.
  it("routes back to the most recently registered handler", () => {
    const stack = createBackHandlerStack();
    const calls: string[] = [];
    stack.push(() => { calls.push("screen"); return true; });
    stack.push(() => { calls.push("sheet"); return true; });

    stack.handle();
    expect(calls).toEqual(["sheet"]);
  });

  // A handler that declines (returns false) passes the press down, so a screen can opt out without
  // knowing what is below it.
  it("falls through to the next handler when one declines", () => {
    const stack = createBackHandlerStack();
    const calls: string[] = [];
    stack.push(() => { calls.push("screen"); return true; });
    stack.push(() => { calls.push("sheet"); return false; });

    stack.handle();
    expect(calls).toEqual(["sheet", "screen"]);
  });

  // Unregistering must not disturb handlers registered after it - unmount order is not registration
  // order in React.
  it("removes a handler without shifting the others", () => {
    const stack = createBackHandlerStack();
    const calls: string[] = [];
    const remove = stack.push(() => { calls.push("first"); return true; });
    stack.push(() => { calls.push("second"); return true; });
    remove();

    stack.handle();
    expect(calls).toEqual(["second"]);
  });

  // With nothing registered the press is NOT swallowed, so the OS default (exit) still applies on
  // the root screen. Swallowing it there traps the user in the app.
  it("reports unhandled when the stack is empty", () => {
    expect(createBackHandlerStack().handle()).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
cd frontend && pnpm --filter @sethu/core test
```

- [ ] **Step 3: Add the plugins**

```bash
cd frontend && pnpm --filter @sethu/core add @capacitor/haptics @capacitor/keyboard @capacitor/status-bar
```

`@capacitor/app` is already a dependency (the resume listener uses it).

- [ ] **Step 4: Implement the back-button stack**

A last-in-first-out stack, because that is the order a user perceives: a sheet opened over a screen must consume back before the screen does. Wire it to `App.addListener("backButton", …)` on Android only — iOS has no hardware back, and registering there is dead code that reads as support.

- [ ] **Step 5: Haptics on the three moments that earn them**

OTP accepted, going online, and completing a job. **Not** on every tap: haptics on ordinary navigation is the thing that makes an app feel cheap rather than native, and Android users disable system haptics precisely because apps overuse them.

- [ ] **Step 6: Keyboard handling**

`resize: "native"` in `capacitor.config.ts` for both apps, so the OTP and phone fields are not covered by the keyboard — currently they are, on a small Android handset.

- [ ] **Step 7: Status bar**

Tint matched to the app bar, with light icons on dark and dark on light. Re-applied on resume, since the OS resets it.

- [ ] **Step 8: Make `Sheet` feel native**

Drag-to-dismiss on both platforms, honouring `prefers-reduced-motion`. The `OtpSheet` in the provider app is the one a technician touches on every job, so it is the one this is for.

- [ ] **Step 9: Test, gate, CLAUDE.md, commit**

```bash
cd frontend && pnpm --filter @sethu/core test && \
  pnpm turbo build && pnpm turbo typecheck && pnpm lint && pnpm format:check && pnpm i18n:check
git add frontend
git commit -m "feat(core): add native platform behaviour across the apps

Android's back button was unhandled, so a back press exited the app from any
screen - a technician tapping back to close a sheet lost the whole app. It now
routes through a last-in-first-out handler stack, which is the order a user
perceives: a sheet consumes back before the screen under it. With nothing
registered the press falls through to the OS, so the root screen still exits.

Also: haptics on the three moments that earn them (OTP accepted, going online,
job completed) and nowhere else, keyboard resize so the OTP field is not covered
on a small handset, status-bar tint matched to the app bar and re-applied on
resume, and drag-to-dismiss sheets."
```

---

## Self-Review

**Spec coverage:**

| Spec section | Task |
|---|---|
| §1 session login, longevity, break-glass | 8 (session), 1 (audience) |
| §1 one credential / token race | 8 |
| §1 RBAC audience, demo bypass, absent default | 1 |
| §2 push as only channel, permission hard gate | 6, 12 |
| §2 device tokens, stale-token deletion | 5, 6 |
| §3 `/me/profile`, standing enum only, no `on_leave` | 2 |
| §4 screens, completed-today | 9, 4 |
| §5 cash read-only + clearing log | 3, 11 |
| §6 location while online, foreground only | 10 |
| §7 shell refactor, tab bar slot | 7 |
| §8 testing | every task leads with its test |
| §9 deployment | 14 |
| §10 exit criteria | 14 |

**Gaps found and closed during review:** ops break-glass to force a technician online (spec §1) has **no task** — it is an admin-console change, and the console is not otherwise touched in this slice. Recorded below as deferred rather than silently dropped.

**Type consistency:** `identity.Audience` (Task 1) is consumed by name in Task 8. `providerops.TechnicianSelfState` (Task 2) matches the `myProfileOutput` fields. `push.Notification`/`push.Sender`/`ErrTokenUnregistered` (Task 5) are the exact names used in Task 6. `MobileShellProps.tabBar` (Task 7) is the prop passed in Tasks 9–13. `shouldTrackLocation` (Task 10) takes the permission status `usePushPermission` (Task 12) returns.

## Deferred, with reasons

- **Ops force-online break-glass** — spec §1 calls for it; it belongs to the admin console, which this slice does not otherwise touch. Until it lands, a technician who cannot authenticate has no path back into the roster except a phone call. Worth doing before the demand test.
- **hi/te copy** for the new `provider` namespace ships as English placeholders behind the slice 1 Part 15 exception, for a translator.
- **Customer-app push** — the device registry and endpoints are role-agnostic and ready; wiring the customer app is a later slice.
