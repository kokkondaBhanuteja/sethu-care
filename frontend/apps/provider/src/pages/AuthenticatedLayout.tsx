import { Outlet } from "react-router";

import { useAvailability } from "../features/availability/useAvailability";
import { useOnlineLocation } from "../features/availability/useOnlineLocation";

/**
 * The parent element for every `RequireSession` + `RequirePushPermission`-gated route (today, the
 * job screen, account) — see `App.tsx`'s nested route. Renders nothing of its own but an
 * `<Outlet />`; its entire reason to exist is mounting `useOnlineLocation` SOMEWHERE THAT SURVIVES
 * NAVIGATION BETWEEN THOSE SCREENS.
 *
 * THE BUG THIS FIXES: `useOnlineLocation` used to be called inside `TodayPage` alone. A technician
 * who went online, then opened a job or their account, left `/`'s screen (and the hook with it)
 * unmounted while still ONLINE — exactly the idle-online population dispatch ranks on. It regressed
 * silently: no error, no symptom, `last_lat`/`last_lng` simply stop updating and dispatch quietly
 * ranks on the sentinel again, the exact failure this whole feature exists to prevent. It was
 * harmless only because `job`/`account` were still placeholders with nothing to navigate to; Task
 * 11/13 giving them real content would have made a technician hit this on their very first job.
 *
 * A react-router NESTED route is what makes this actually work: `<Outlet />`'s parent
 * (`AuthenticatedLayout`, this component) stays mounted across every navigation between its child
 * routes — only the `<Outlet />`'s content swaps. `useOnlineLocation` itself does not care which
 * screen is active; its trigger is `shouldTrackLocation(online, appActive, permission)` — see that
 * function's own comment. This component is simply the one place stable enough to hold it.
 *
 * `useAvailability()` is called again here (a second query subscription against the same cache
 * entry `TodayPage`'s own call reads — TanStack Query dedupes by query key, so this is not a second
 * network request) rather than threading `online` down as a prop, because a prop would require
 * every future child route to remember to forward it — the same "implied by a dependency array"
 * failure mode `shouldTrackLocation` is deliberately pure to avoid.
 */
export function AuthenticatedLayout() {
  const availability = useAvailability();
  useOnlineLocation(availability.online);

  return <Outlet />;
}
