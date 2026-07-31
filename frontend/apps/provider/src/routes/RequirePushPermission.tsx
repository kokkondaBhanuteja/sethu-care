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
 */
export function RequirePushPermission({ children }: { children: ReactNode }) {
  const { isBlocking } = usePushPermission();

  if (isBlocking) {
    return <Navigate to={PROVIDER_ROUTES.notificationsRequired} replace />;
  }
  return <>{children}</>;
}
