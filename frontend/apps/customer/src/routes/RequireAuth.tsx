import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useSession } from "@sethu/core";

import { ROUTES } from "./routes.constants";

/**
 * Gate for the routes that genuinely need a customer.
 *
 * Browsing is anonymous by design, so this wraps only the tail of the funnel — address, confirm, a
 * booking, the account tab. The catalog is deliberately outside it: the backend's category and
 * service reads carry no security requirement, and asking someone to make an account before they can
 * see whether you offer what they need loses them at the door.
 *
 * `state.from` carries the route they wanted so sign-in can return them to it. Without it, a customer
 * who tapped Book gets dropped on the home screen after signing in and has to find the service again
 * — which is where a first booking is abandoned.
 *
 * `replace` keeps the guarded route out of history: back from sign-in must not bounce off the guard
 * straight into sign-in again.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const status = useSession((state) => state.status);
  const location = useLocation();

  // "loading" is the window where the stored token is being read. Rendering nothing beats a redirect:
  // sending a signed-in customer to sign-in for one frame is a flash of the wrong screen, and on a
  // slow device it is long enough to see.
  if (status === "loading") return null;

  if (status !== "authenticated") {
    return <Navigate to={ROUTES.signIn} replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
