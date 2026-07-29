import { TICKETS_BACKED } from "../lib/env";
import { ROUTES } from "../routes/routes.constants";

// Whether a navigation destination leads to a placeholder rather than a working screen.
//
// Two independent reasons, deliberately kept apart:
//
//   - STATIC — `comingSoon` on the item itself. Services, Pricing, Reports and Platform settings are
//     named by the route table and drawn by no artifact; they need design before engineering.
//   - UNBACKED — the section is built but nothing serves it. Customers and Analytics used to be
//     here; both now run on real endpoints (`internal/customerops`, `internal/ops/analytics.go`).
//     **Tickets is the one that remains**: there is no ticket table, domain service or intake flow
//     anywhere in the system, and `/ops/tickets*` answers 501, so the screens can only ever render
//     invented threads — and an operator who works an invented queue believes real customers have
//     been answered.
//
// This lives here, not in `navigation.constants.ts`, because the Playwright suite imports that
// table directly in Node to drive the rail from the app's own data, and anything reaching for
// Vite-only globals would break there. Constants stay pure data; the question is asked here, by
// rendered code only.

/** Sections that are built but have nothing behind them. Emptying this list retires the gate. */
const UNBACKED_ROUTES: readonly string[] = [ROUTES.tickets];

/**
 * True when `to` belongs to a section whose endpoints are not implemented yet.
 *
 * On the MOCK branch this is always false: dev and the Playwright suite run against the typed mocks,
 * where the section genuinely has data and is worth reviewing. The gate exists for the branch that
 * talks to a real server — which is exactly the branch where the 501 would otherwise be papered over
 * with invented records. The route targets read `TICKETS_BACKED` the same way, so a row and the page
 * it points at are always in step.
 */
export function isUnbackedSection(to: string): boolean {
  if (TICKETS_BACKED) return false;
  return UNBACKED_ROUTES.some((route) => to === route || to.startsWith(`${route}/`));
}

/** The one question a nav renderer asks: does this row lead somewhere real? */
export function isPlaceholderDestination(item: { to: string; comingSoon?: boolean }): boolean {
  return item.comingSoon === true || isUnbackedSection(item.to);
}
