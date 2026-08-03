import { ROUTES } from "../../routes/routes.constants";
import { ALERT_SUBJECT_KINDS, type AlertSubject, type AlertSubjectKind } from "./alerts.types";

/**
 * Where each subject kind opens. Exhaustive over `AlertSubjectKind` on purpose: a new kind is a
 * compile error here rather than a subject that silently opens the wrong screen.
 *
 * `order` maps to NO route deliberately. This console has no order detail screen — `ROUTES` has
 * `products` (the appliance CATALOGUE, slice C1) and nothing at all for a placed order — so any
 * route composed for an ORDER subject would be a dead link, and a dead link is worse than no
 * affordance: it costs the operator a navigation and a not-found before they learn there is nothing
 * to open. Callers render the reference (`#O-…`) as plain text instead, and every Open control they
 * drive is already built to be absent/disabled when the route is null. Give orders a detail screen
 * and this one line becomes the wiring.
 */
const SUBJECT_ROUTES: Readonly<Record<AlertSubjectKind, ((subjectId: string) => string) | null>> = {
  [ALERT_SUBJECT_KINDS.booking]: ROUTES.bookingDetail,
  [ALERT_SUBJECT_KINDS.provider]: ROUTES.providerDetail,
  [ALERT_SUBJECT_KINDS.order]: null,
};

/** The record's own screen, or null when this console has none for that kind. */
export function routeForRecord(kind: AlertSubjectKind, recordId: string): string | null {
  const route = SUBJECT_ROUTES[kind];
  return route ? route(recordId) : null;
}

/**
 * Where an alert points. Alert Detail implements no action flow of its own — it hands off to the
 * feature that owns the record, so "assign a provider" is the same screen whichever door you came
 * through (spec §6.21).
 */
export function recordRouteFor(subject: AlertSubject | null): string | null {
  if (!subject) return null;
  return routeForRecord(subject.kind, subject.id);
}

/** The contextual fix for an unplaced booking: the rescue-only assign screen. */
export function assignRouteFor(subject: AlertSubject | null): string | null {
  if (!subject || subject.kind !== ALERT_SUBJECT_KINDS.booking) return null;
  return ROUTES.bookingAssign(subject.id);
}
