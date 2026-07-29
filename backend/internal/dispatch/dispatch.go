// Package dispatch assigns waiting bookings to technicians, automatically.
//
// It owns no aggregate. Like internal/rescue, it reads across modules and commands
// booking.Apply for every write — so the state machine, the authorization rules, the version CAS
// and the outbox all behave exactly as they do for a human operator. The only thing that differs
// is who is acting: a nil Actor with admin authority, the same "system" identity
// ops.StartSearch already uses to move CONFIRMED → SEARCHING.
//
// WHY A TICKER AND NOT AN OUTBOX CONSUMER. Entering SEARCHING publishes nothing:
// booking.publishedEventFor returns no topic for ActionSearch, so there is no event to subscribe
// to. Dispatch is also inherently time-based — a booking that finds nobody now must be retried
// shortly, and abandoned after a timeout — and neither of those is an event either. A ticker over
// the bookings that are actually waiting is the honest shape.
package dispatch

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// Options tunes the worker. They arrive as a plain value from the composition root — this
// package must not import config, the same rule internal/ops follows.
type Options struct {
	// Enabled turns the worker off entirely. See the concurrency note on Run.
	Enabled bool
	// Interval is how often the worker looks for waiting bookings. Short, because the customer
	// is watching a spinner: the live screen polls every few seconds, so a long interval shows
	// them "Finding your technician…" while a free technician sits idle.
	Interval time.Duration
	// Timeout is how long a booking may wait before it is failed. Generous by default: failing
	// early mints a goodwill credit and tells a customer we could not help them, which is worse
	// than a slightly longer wait.
	Timeout time.Duration
	// BatchSize caps how many waiting bookings one tick considers.
	BatchSize int32
	// CandidateLimit caps how many technicians are considered per booking.
	CandidateLimit int32
}

// DefaultOptions are what the service runs with unless the environment overrides them.
func DefaultOptions() Options {
	return Options{
		Enabled:        true,
		Interval:       5 * time.Second,
		Timeout:        10 * time.Minute,
		BatchSize:      50,
		CandidateLimit: 5,
	}
}

// Worker is the dispatch loop.
type Worker struct {
	pool     *pgxpool.Pool
	bookings *booking.Service
	opts     Options
	log      *slog.Logger
}

// New builds the worker. bookings is required — every write goes through it.
func New(pool *pgxpool.Pool, bookings *booking.Service, opts Options, log *slog.Logger) *Worker {
	if log == nil {
		log = slog.Default()
	}
	return &Worker{pool: pool, bookings: bookings, opts: opts, log: log}
}

// Run ticks until the context is cancelled.
//
// CONCURRENCY LIMIT, STATED PLAINLY: run exactly one of these. Two workers cannot double-assign
// the same BOOKING — the version CAS makes one of them lose — but nothing stops them assigning
// the same TECHNICIAN to two different bookings in the same instant. The constraint that would
// catch it, bookings_no_double_book, only applies WHERE scheduled_for IS NOT NULL, and immediate
// bookings never set it; Apply's per-technician lock needs Redis, which is not deployed. So a
// multi-replica deployment must set Enabled on one instance only.
func (worker *Worker) Run(ctx context.Context) error {
	if !worker.opts.Enabled {
		worker.log.Info("dispatch worker disabled")
		return nil
	}
	worker.log.Info("dispatch worker started",
		"interval", worker.opts.Interval, "timeout", worker.opts.Timeout,
		"note", "run exactly one instance — see Worker.Run")

	ticker := time.NewTicker(worker.opts.Interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			worker.log.Info("dispatch worker stopping")
			return ctx.Err()
		case <-ticker.C:
			assigned, failed, err := worker.Tick(ctx)
			if err != nil {
				// A failing tick is not fatal: the next one re-reads the same bookings.
				worker.log.Error("dispatch tick", "err", err)
				continue
			}
			if assigned > 0 || failed > 0 {
				worker.log.Info("dispatch tick", "assigned", assigned, "failed", failed)
			}
		}
	}
}

// Tick runs one pass. Exported so tests can drive it without waiting on a clock.
func (worker *Worker) Tick(ctx context.Context) (assigned int, failed int, err error) {
	queries := sqlcgen.New(worker.pool)

	waiting, err := queries.ListSearchingBookingsForDispatch(ctx, worker.opts.BatchSize)
	if err != nil {
		return 0, 0, fmt.Errorf("listing searching bookings: %w", err)
	}

	// One technician may be assigned at most once per tick. Without this, every booking in the
	// batch would be offered the same nearest technician and all but the first would fail the
	// capacity check on the next pass — churning the log and delaying real assignments.
	claimed := make(map[uuid.UUID]struct{}, len(waiting))

	for _, row := range waiting {
		didAssign, assignErr := worker.assignOne(ctx, queries, row, claimed)
		if assignErr != nil {
			worker.log.Error("dispatching booking", "booking_id", row.ID, "err", assignErr)
			continue
		}
		if didAssign {
			assigned++
			continue
		}
		if worker.expired(row.SearchingSince) {
			if worker.failOne(ctx, row) {
				failed++
			}
		}
	}
	return assigned, failed, nil
}

// assignOne tries each candidate in rank order until one sticks.
func (worker *Worker) assignOne(
	ctx context.Context,
	queries *sqlcgen.Queries,
	row sqlcgen.ListSearchingBookingsForDispatchRow,
	claimed map[uuid.UUID]struct{},
) (bool, error) {
	candidates, err := queries.ListDispatchCandidates(ctx, sqlcgen.ListDispatchCandidatesParams{
		BookingID: row.ID,
		RowLimit:  worker.opts.CandidateLimit,
	})
	if err != nil {
		return false, fmt.Errorf("listing candidates: %w", err)
	}

	for rank, candidate := range candidates {
		if _, taken := claimed[candidate.UserID]; taken {
			continue
		}

		meta := dispatchMeta{}
		meta.Dispatch.Auto = true
		meta.Dispatch.Rank = rank
		meta.Dispatch.Candidates = len(candidates)
		meta.Dispatch.DistanceMetres = candidate.DistanceMetres
		meta.Dispatch.WaitedSeconds = worker.waited(row.SearchingSince)

		technicianID := candidate.UserID
		expected := row.Version
		_, applyErr := worker.bookings.Apply(ctx, row.ID, booking.ActionAssign, booking.TransitionInput{
			// Nil actor is the system. ActorRole must still be admin: ASSIGN is admin-only in
			// CanPerform, and the nil actor only bypasses the ownership half of authorization.
			Actor:            nil,
			ActorRole:        identity.RoleAdmin,
			AssignTechnician: &technicianID,
			ExpectedVersion:  &expected,
			Meta:             marshalMeta(meta),
		})
		if applyErr == nil {
			claimed[candidate.UserID] = struct{}{}
			return true, nil
		}
		if benign(applyErr) {
			// The booking moved on, or someone beat us to it. Either way it is no longer ours.
			return false, nil
		}
		var scheduleConflict *booking.ScheduleConflictError
		if errors.As(applyErr, &scheduleConflict) {
			// This technician just took another job. Try the next candidate for this booking.
			continue
		}
		return false, fmt.Errorf("assigning %s to %s: %w", row.ID, candidate.UserID, applyErr)
	}
	return false, nil
}

// failOne gives up on a booking that has waited too long. It reports whether the booking was
// actually failed, so a benign race does not inflate the count.
//
// FAIL needs no wiring beyond this: {SEARCHING, FAIL} is already a legal transition, and the
// booking.failed consumer already issues the goodwill credit and sends the apology.
func (worker *Worker) failOne(ctx context.Context, row sqlcgen.ListSearchingBookingsForDispatchRow) bool {
	meta := dispatchMeta{}
	meta.Dispatch.Auto = true
	meta.Dispatch.Reason = "NO_CANDIDATES"
	meta.Dispatch.WaitedSeconds = worker.waited(row.SearchingSince)

	expected := row.Version
	_, err := worker.bookings.Apply(ctx, row.ID, booking.ActionFail, booking.TransitionInput{
		Actor:           nil,
		ActorRole:       identity.RoleAdmin,
		ExpectedVersion: &expected,
		Meta:            marshalMeta(meta),
	})
	if err == nil {
		worker.log.Warn("no technician found; booking failed",
			"booking_id", row.ID, "waited_seconds", meta.Dispatch.WaitedSeconds)
		return true
	}
	if !benign(err) {
		worker.log.Error("failing booking", "booking_id", row.ID, "err", err)
	}
	return false
}

func (worker *Worker) expired(searchingSince pgtype.Timestamptz) bool {
	if !searchingSince.Valid {
		return false
	}
	return time.Since(searchingSince.Time) > worker.opts.Timeout
}

func (worker *Worker) waited(searchingSince pgtype.Timestamptz) int {
	if !searchingSince.Valid {
		return 0
	}
	return int(time.Since(searchingSince.Time).Seconds())
}

// benign reports whether a transition failure means "this booking is no longer ours to act on".
// Same classification ops.StartSearch uses: the loop converges instead of thrashing.
func benign(err error) bool {
	var illegal *booking.IllegalTransitionError
	var conflict *booking.ConflictError
	return errors.As(err, &illegal) ||
		errors.As(err, &conflict) ||
		errors.Is(err, booking.ErrBookingNotFound)
}

// dispatchMeta rides on the booking_events row, so the admin timeline can tell an automatic
// assignment from a human one — and, when a booking fails, say why. It follows rescue's
// convention of a single named object under the event's meta.
type dispatchMeta struct {
	Dispatch struct {
		Auto           bool    `json:"auto"`
		Rank           int     `json:"rank,omitempty"`
		Candidates     int     `json:"candidates,omitempty"`
		DistanceMetres float64 `json:"distance_metres,omitempty"`
		WaitedSeconds  int     `json:"waited_seconds,omitempty"`
		Reason         string  `json:"reason,omitempty"`
	} `json:"dispatch"`
}

func marshalMeta(meta dispatchMeta) []byte {
	encoded, err := json.Marshal(meta)
	if err != nil {
		// The meta is diagnostic. Losing it must never cost us the assignment itself.
		return []byte("{}")
	}
	return encoded
}
