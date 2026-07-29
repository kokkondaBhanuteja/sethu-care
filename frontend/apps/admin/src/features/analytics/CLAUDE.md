# apps/admin/src/features/analytics

Scope: The Analytics Summary — `/analytics` (spec §6.28), reached from the mobile More menu and the
desktop rail's Records group.

Purpose: Answer *"how are we doing?"* in a glance — never *"why?"*. A fixed metric set and three
breakdowns over Today / Week / Month. The screen is deliberately shallow: no custom date ranges, no
cross-filtering, no exports, charts limited to a sparkline and horizontal bars (§6.28). Anything
deeper belongs in Reports, and the footer link says so. Design: desktop artifact BOX 5 language,
mobile BOX (§6.28 sketch).

## Contents

- `AnalyticsSummary.{desktop,mobile}.tsx` — the two shells over one `useAnalytics` hook. Desktop:
  period switch + refresh as Topbar page actions, then PageShell rhythm; breakdowns spread to three
  columns from `xl:`. Mobile: refresh in the app bar, the period switch pinned above `MobileScroll`,
  breakdowns stacked. Neither surface renders the other's shape.
- `AnalyticsContent.tsx` — the body both shells share: the §4.10 states via `QueryBoundary`
  (a period with no data is the genuine empty, distinct from a failed load), then metrics →
  breakdowns → footer.
- `AnalyticsMetrics.tsx` — Bookings featured with its `Sparkline`, the other nine metrics as a
  `KpiTile` grid. Every figure is formatted through `lib/format`; every movement is a `MetricTrend`.
- `MetricTrend.tsx` — the ▲/▼ delta. Colour is SEMANTIC, never directional (a rising cancellation
  rate or assign time is bad news → red up-arrow); the direction word + a "better"/"worse" tone
  carry the meaning for AT. **Promotion candidate**: the dashboard's inline `TrendLine` is the same
  idea — a shared `components/ui/MetricTrend` would retire both.
- `AnalyticsCard.tsx` — the icon-headed Card the three breakdowns share.
- `TopServicesCard.tsx` (horizontal `ProgressBar`s scaled to the busiest service),
  `CancellationReasonsCard.tsx` (reason · count list, labelled from the cancel form's own map), `ZonePerformanceCard.tsx` (name · jobs ·
  completion · a health dot — colour never stands alone, so the dot ships an sr-only word).
- `AnalyticsFooter.tsx` — the "deeper cuts live in Reports" link (§6.28).
- `AnalyticsPeriodSwitch.tsx` — the Today / Week / Month `Segmented`.
- `AnalyticsSkeletons.tsx` — mirrors the loaded layout so numbers land in place.
- `useAnalytics.ts` — period state + the 5-minute-cached summary query (§6.28).
- `analytics.{types,constants,fixtures,mock,api}.ts` — the data boundary.

## Business logic

- **Situational awareness only.** The deliberate constraints (§6.28) are the feature: a phone-sized
  chart with five filters is a worse tool than no chart. New "analysis" affordances do not belong
  here — they belong in Reports.
- **Semantic trend colour**, never directional — see `MetricTrend`. The single source of the
  good/bad call is each metric's `MetricDelta.isGood`, set by the server.
- **Server content is rendered as-is.** Service names and zone names are data (they may arrive in
  Devanagari/Telugu), not UI chrome — only the chrome is localised. Cancellation reasons are the
  exception and travel as CODES, because they are a closed vocabulary this console already words in
  three locales.
- **Metrics can fail independently** (§6.28 Partial state): the contract allows a metric to be
  absent server-side without blanking the screen. The mock ships a complete summary; when the real
  endpoint can return partial data, widen the metric fields to nullable and dash the missing ones.

## Backend

`GET /ops/analytics/summary?period=` is **REAL** (`backend/internal/ops/analytics.go`): with mocks
off the read is sdk call → pure mapper (`analytics.api.map.ts`) → `AnalyticsSummary`. Every metric
ships a delta against the same window shifted back by its own length, and the four figures the Live
dashboard also shows are computed by the same `windowMetrics` helper, so the two screens can never
disagree about one number for one window. The mock branch is untouched.

Cancellation reasons arrive as CODES, not prose, and are labelled from
`adminBookingActions:cancel.reason.*` — the same map the cancel form offers — so an operator sees the
exact words they picked when they cancelled. A cancellation recorded outside the rescue flow arrives
as `unspecified` (grouped, never dropped: a silently smaller total would misstate the picture) and is
labelled from this feature's own namespace.

Reaching the states in dev: `VITE_MOCK_MODE=error|empty|slow` drives error / empty / skeleton.

## Dependencies

`@sethu/ui-web` (`KpiTile`, `Sparkline`, `ProgressBar`, `Card` anatomy, `IconChip`),
`components/ui/*`, `components/states/QueryBoundary`, `layouts/{Topbar,MobileAppBar,PageMain}`,
`lib/format`, `routes/routes.constants`, `mocks/mockTransport`, `@tanstack/react-query`,
`@sethu/i18n` (namespace `adminAnalytics`), lucide-react.

## Boundaries

No sibling-feature imports. The footer links out through `ROUTES` only. Money, percentages and
durations are formatted only through `lib/format`. Inside `IconChip` slots lucide glyphs are passed
raw; elsewhere icons go through `components/ui/Icon`. No BEM class from `styles/components.css`, no
arbitrary Tailwind values.

## Impacted modules

`pages/AnalyticsPage.tsx`; the Analytics item in `layouts/navigation.constants.ts` and the More-menu
row in `features/settings/settings.constants.ts`.
