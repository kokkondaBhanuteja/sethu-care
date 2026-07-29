package ops

// The admin console's Analytics Summary (admin spec §6.28). It answers "how are we doing?", never
// "why?" — a fixed metric set over one of three windows, with three breakdowns and no
// cross-filtering. Anything deeper belongs in Reports.
//
// Every metric ships a delta against the SAME window shifted back by its own length, because a
// figure with nothing to compare it to tells an operator nothing. `IsGood` — not the sign — decides
// the colour the console paints: a rising cancellation rate and a rising assignment time are both
// bad news while both are "up".
//
// The four figures the Live dashboard already computes are read through the same `windowMetrics`
// helper it uses, so the two screens can never disagree about the same number for the same window.

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// AnalyticsPeriod is one of the three windows the summary offers.
type AnalyticsPeriod string

const (
	// AnalyticsToday is midnight IST to now.
	AnalyticsToday AnalyticsPeriod = "today"
	// AnalyticsWeek is the last seven days.
	AnalyticsWeek AnalyticsPeriod = "week"
	// AnalyticsMonth is the last thirty days.
	AnalyticsMonth AnalyticsPeriod = "month"
)

// BreakdownLimit caps every breakdown. The screen draws a small fixed number of bars; returning
// more would be data the operator never sees, computed on every poll.
const BreakdownLimit int32 = 6

// ZoneHealth is the dot beside a zone row. Set by the server, never derived in the view — the
// thresholds are a platform judgement, not a styling choice.
type ZoneHealth string

const (
	ZoneHealthGood  ZoneHealth = "good"
	ZoneHealthWatch ZoneHealth = "watch"
	ZoneHealthRisk  ZoneHealth = "risk"
)

// The completion rates that separate the three zone-health bands.
const (
	zoneHealthGoodAbove  = 0.85
	zoneHealthWatchAbove = 0.60
)

// ServiceVolume is one TOP SERVICES row.
type ServiceVolume struct {
	Service string
	Count   int32
}

// CancellationReason is one CANCELLATION REASONS row. The code is the stored vocabulary; the
// console localises it, so no prose crosses the wire.
type CancellationReason struct {
	ReasonCode string
	Count      int32
}

// ZonePerformance is one ZONE PERFORMANCE row.
type ZonePerformance struct {
	Zone           string
	Jobs           int32
	CompletionRate float64
	Health         ZoneHealth
}

// AnalyticsSummary is the whole §6.28 read model.
type AnalyticsSummary struct {
	Period AnalyticsPeriod

	Bookings          int32
	BookingsDelta     MetricDelta
	BookingsSparkline []int32

	RevenuePaise int64
	RevenueDelta MetricDelta

	CompletionRate  float64
	CompletionDelta RateDelta

	AvgAssignMs    int64
	AvgAssignDelta MetricDelta

	ActiveProviders      int32
	ActiveProvidersDelta MetricDelta

	CancellationRate  float64
	CancellationDelta RateDelta

	AvgRating      float64
	AvgRatingDelta RateDelta

	AdminVerifiedCompletions int32
	AdminVerifiedDelta       MetricDelta

	Escalations      int32
	EscalationsDelta MetricDelta

	AvgAckMs    int64
	AvgAckDelta MetricDelta

	TopServices         []ServiceVolume
	CancellationReasons []CancellationReason
	Zones               []ZonePerformance

	UpdatedAt time.Time
}

// AnalyticsSummaryFor computes the summary for one period.
func (service *Service) AnalyticsSummaryFor(ctx context.Context, period AnalyticsPeriod) (AnalyticsSummary, error) {
	now := time.Now()
	from, err := analyticsWindowStart(period, now)
	if err != nil {
		return AnalyticsSummary{}, err
	}
	// The comparison window is this window's own length shifted back, so "week" compares against
	// the previous week rather than yesterday.
	windowLength := now.Sub(from)
	previousFrom, previousTo := from.Add(-windowLength), now.Add(-windowLength)

	current, err := service.windowMetrics(ctx, from, now)
	if err != nil {
		return AnalyticsSummary{}, err
	}
	previous, err := service.windowMetrics(ctx, previousFrom, previousTo)
	if err != nil {
		return AnalyticsSummary{}, err
	}
	currentTotals, err := service.analyticsTotals(ctx, from, now)
	if err != nil {
		return AnalyticsSummary{}, err
	}
	previousTotals, err := service.analyticsTotals(ctx, previousFrom, previousTo)
	if err != nil {
		return AnalyticsSummary{}, err
	}

	summary := AnalyticsSummary{
		Period:            period,
		Bookings:          current.bookings,
		BookingsDelta:     goodWhenUp(int64(current.bookings) - int64(previous.bookings)),
		BookingsSparkline: current.sparkBookings,
		RevenuePaise:      current.revenuePaise,
		RevenueDelta:      goodWhenUp(current.revenuePaise - previous.revenuePaise),
		CompletionRate:    current.completionRate(),
		AvgAssignMs:       current.avgAssignMs(),

		ActiveProviders:          currentTotals.activeProviders,
		ActiveProvidersDelta:     goodWhenUp(int64(currentTotals.activeProviders) - int64(previousTotals.activeProviders)),
		CancellationRate:         currentTotals.cancellationRate(),
		AvgRating:                currentTotals.avgRating,
		AdminVerifiedCompletions: currentTotals.adminVerifiedCompletions,
		Escalations:              currentTotals.escalations,
		AvgAckMs:                 int64(currentTotals.avgAckMs),

		UpdatedAt: now.UTC(),
	}

	completionDelta := current.completionRate() - previous.completionRate()
	summary.CompletionDelta = RateDelta{Value: completionDelta, IsGood: completionDelta >= 0}

	assignDelta := current.avgAssignMs() - previous.avgAssignMs()
	summary.AvgAssignDelta = MetricDelta{Value: assignDelta, IsGood: assignDelta <= 0}

	// Falling is good for all three of these — fewer cancellations, fewer completions an admin had
	// to assert by hand, fewer escalations, and a shorter time to acknowledge a critical alert.
	cancellationDelta := currentTotals.cancellationRate() - previousTotals.cancellationRate()
	summary.CancellationDelta = RateDelta{Value: cancellationDelta, IsGood: cancellationDelta <= 0}

	ratingDelta := currentTotals.avgRating - previousTotals.avgRating
	summary.AvgRatingDelta = RateDelta{Value: ratingDelta, IsGood: ratingDelta >= 0}

	verifiedDelta := int64(currentTotals.adminVerifiedCompletions) - int64(previousTotals.adminVerifiedCompletions)
	summary.AdminVerifiedDelta = MetricDelta{Value: verifiedDelta, IsGood: verifiedDelta <= 0}

	escalationDelta := int64(currentTotals.escalations) - int64(previousTotals.escalations)
	summary.EscalationsDelta = MetricDelta{Value: escalationDelta, IsGood: escalationDelta <= 0}

	ackDelta := int64(currentTotals.avgAckMs) - int64(previousTotals.avgAckMs)
	summary.AvgAckDelta = MetricDelta{Value: ackDelta, IsGood: ackDelta <= 0}

	if err := service.analyticsBreakdowns(ctx, from, now, &summary); err != nil {
		return AnalyticsSummary{}, err
	}
	return summary, nil
}

// analyticsWindowStart resolves a period name to the moment its window opens. Today is midnight
// IST — the operator's day, not UTC's.
func analyticsWindowStart(period AnalyticsPeriod, now time.Time) (time.Time, error) {
	switch period {
	case AnalyticsToday, "":
		year, month, day := now.In(istZone).Date()
		return time.Date(year, month, day, 0, 0, 0, 0, istZone), nil
	case AnalyticsWeek:
		return now.AddDate(0, 0, -7), nil
	case AnalyticsMonth:
		return now.AddDate(0, 0, -30), nil
	default:
		return time.Time{}, fmt.Errorf("ops: unknown analytics period %q", period)
	}
}

// analyticsTotals is one window's single-row aggregates.
type analyticsTotals struct {
	cancelled                int32
	terminal                 int32
	escalations              int32
	adminVerifiedCompletions int32
	avgRating                float64
	activeProviders          int32
	avgAckMs                 float64
}

func (totals analyticsTotals) cancellationRate() float64 {
	if totals.terminal == 0 {
		return 0
	}
	return float64(totals.cancelled) / float64(totals.terminal)
}

func (service *Service) analyticsTotals(ctx context.Context, from, to time.Time) (analyticsTotals, error) {
	row, err := sqlcgen.New(service.pool).AnalyticsWindowTotals(ctx, sqlcgen.AnalyticsWindowTotalsParams{
		FromTime: pgtype.Timestamptz{Time: from, Valid: true},
		ToTime:   pgtype.Timestamptz{Time: to, Valid: true},
	})
	if err != nil {
		return analyticsTotals{}, fmt.Errorf("reading analytics totals: %w", err)
	}
	return analyticsTotals{
		cancelled:                row.Cancelled,
		terminal:                 row.Terminal,
		escalations:              row.Escalations,
		adminVerifiedCompletions: row.AdminVerifiedCompletions,
		avgRating:                row.AvgRating,
		activeProviders:          row.ActiveProviders,
		avgAckMs:                 row.AvgAckMs,
	}, nil
}

// analyticsBreakdowns fills the three bar sections. They describe the CURRENT window only — a
// breakdown has no meaningful delta, and drawing one would invite an operator to read movement
// into a reordered bar chart.
func (service *Service) analyticsBreakdowns(ctx context.Context, from, to time.Time, summary *AnalyticsSummary) error {
	queries := sqlcgen.New(service.pool)
	fromTs := pgtype.Timestamptz{Time: from, Valid: true}
	toTs := pgtype.Timestamptz{Time: to, Valid: true}

	services, err := queries.AnalyticsTopServices(ctx, sqlcgen.AnalyticsTopServicesParams{
		FromTime: fromTs, ToTime: toTs, RowLimit: BreakdownLimit,
	})
	if err != nil {
		return fmt.Errorf("reading top services: %w", err)
	}
	summary.TopServices = make([]ServiceVolume, 0, len(services))
	for _, row := range services {
		summary.TopServices = append(summary.TopServices, ServiceVolume{Service: row.ServiceName, Count: row.Jobs})
	}

	reasons, err := queries.AnalyticsCancellationReasons(ctx, sqlcgen.AnalyticsCancellationReasonsParams{
		FromTime: fromTs, ToTime: toTs, RowLimit: BreakdownLimit,
	})
	if err != nil {
		return fmt.Errorf("reading cancellation reasons: %w", err)
	}
	summary.CancellationReasons = make([]CancellationReason, 0, len(reasons))
	for _, row := range reasons {
		summary.CancellationReasons = append(summary.CancellationReasons,
			CancellationReason{ReasonCode: row.ReasonCode, Count: row.Occurrences})
	}

	zones, err := queries.AnalyticsZonePerformance(ctx, sqlcgen.AnalyticsZonePerformanceParams{
		FromTime: fromTs, ToTime: toTs, RowLimit: BreakdownLimit,
	})
	if err != nil {
		return fmt.Errorf("reading zone performance: %w", err)
	}
	summary.Zones = make([]ZonePerformance, 0, len(zones))
	for _, row := range zones {
		completionRate := 0.0
		if row.Terminal > 0 {
			completionRate = float64(row.Completed) / float64(row.Terminal)
		}
		summary.Zones = append(summary.Zones, ZonePerformance{
			Zone:           row.Zone,
			Jobs:           row.Jobs,
			CompletionRate: completionRate,
			Health:         zoneHealthFor(completionRate, row.Terminal),
		})
	}
	return nil
}

// zoneHealthFor bands a zone's completion rate. A zone with nothing terminal yet is reported
// `good` rather than `risk`: no evidence is not bad evidence, and a red dot on a quiet zone would
// send an operator chasing a problem that has not happened.
func zoneHealthFor(completionRate float64, terminal int32) ZoneHealth {
	if terminal == 0 {
		return ZoneHealthGood
	}
	switch {
	case completionRate >= zoneHealthGoodAbove:
		return ZoneHealthGood
	case completionRate >= zoneHealthWatchAbove:
		return ZoneHealthWatch
	default:
		return ZoneHealthRisk
	}
}
