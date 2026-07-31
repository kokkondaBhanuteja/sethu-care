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
  /** Retained as an ops break-glass for a broken handset (see src/lib/jobToken.ts). Not part of the
   *  routine flow, and reachable without a session — it carries no session to protect. */
  jobLink: "/j/:token",
} as const;
