import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

import { useSession } from "../features/auth/session.store";
import { PROVIDER_ROUTES } from "./routes.constants";

/**
 * Gate for every screen that needs a signed-in technician — which, unlike the customer app, is
 * everything except sign-in and the `/j/:token` break-glass link.
 *
 * `state.from` carries the route the technician wanted so sign-in can return them to it. `replace`
 * keeps the guarded route out of history: back from sign-in must not bounce off the guard straight
 * into sign-in again.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const status = useSession((state) => state.status);
  const location = useLocation();

  // "loading" is the window where the persisted session is being read. Rendering nothing beats a
  // redirect: bouncing a signed-in technician to sign-in for one frame is a flash of the wrong
  // screen, and on a slow device it is long enough to see.
  if (status === "loading") return null;

  if (status !== "authenticated") {
    return <Navigate to={PROVIDER_ROUTES.signIn} replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
