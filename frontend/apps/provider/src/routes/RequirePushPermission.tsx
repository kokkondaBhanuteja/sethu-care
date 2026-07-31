import type { ReactNode } from "react";
import { Navigate } from "react-router";

import { usePushPermission } from "../features/push/usePushPermission";
import { PROVIDER_ROUTES } from "./routes.constants";

/**
 * Gate for every signed-in screen except `PROVIDER_ROUTES.notificationsRequired` itself (wrapping
 * that route here would redirect it into itself) — sign-in and the `/j/:token` break-glass link
 * carry no session and are never wrapped in `RequireSession` either, so they never reach this guard.
 *
 * Push is the only routine channel a job arrives on, so a technician whose permission is blocking
 * (`usePushPermission().isBlocking` — denied, or never decided) cannot reach ANY of today's jobs,
 * the job screen or the account screen until it is resolved. Task 10's availability switch reads the
 * exact same hook, so the switch and this redirect can never disagree about what "blocked" means.
 *
 * Composed with, and mounted inside, `RequireSession` in App.tsx — this guard does not check the
 * session itself.
 *
 * CRITICAL FIX — `status === "loading"` WAITS, it does not redirect. Mirrors `RequireSession`'s own
 * `"loading"` handling exactly. On native, `usePushPermission`'s underlying `checkPermissions()` is
 * asynchronous, so `status` starts `"loading"` on every fresh mount of this guard (e.g. every app
 * relaunch). The previous version read `isBlocking` (which folded "not yet known" into "blocking")
 * on the FIRST render and redirected before that check ever resolved — a technician who had already
 * granted permission was bounced to `notificationsRequired` regardless, and nothing brought them
 * back once the real answer ("granted") came in, because that screen's own hook instance had no way
 * to navigate anywhere. Waiting here instead means this component stays mounted, subscribed to the
 * shared permission store (`usePushPermission.ts`), and re-renders once the real status lands — so a
 * technician who already granted permission reaches the guarded route directly, with no redirect
 * ever happening.
 */
export function RequirePushPermission({ children }: { children: ReactNode }) {
  const { status, isBlocking } = usePushPermission();

  if (status === "loading") return null;

  if (isBlocking) {
    return <Navigate to={PROVIDER_ROUTES.notificationsRequired} replace />;
  }
  return <>{children}</>;
}
