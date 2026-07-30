import { useEffect } from "react";

/**
 * Run a callback when the app comes back to the foreground.
 *
 * WHY THIS EXISTS. Polling is deliberately configured with `refetchIntervalInBackground: false`, so
 * intervals stop while the app is backgrounded — otherwise a booking screen left open keeps hitting the
 * server from a customer's pocket, on their mobile data, for the whole job.
 *
 * The cost of that is a stale first frame on return: someone who backgrounds the app to read the
 * technician's SMS comes back to whatever was true when they left. This closes it by refetching on
 * resume, which is also the moment a customer most wants the truth.
 *
 * DEVIATION FROM THE PLAN, deliberate. The plan specified Capacitor's `appStateChange`, which needs
 * `@capacitor/app` — a plugin neither app currently installs, and adding one means a `cap sync` plus
 * native project changes that cannot be verified without a device or simulator. `visibilitychange` is a
 * web standard that fires in the native WebView on both platforms AND in a browser, so one listener
 * covers every surface this app ships on with no native dependency. If a case turns up that
 * `visibilitychange` misses in the WebView, the plugin is the escalation — and this hook is the only
 * place that would change.
 */
export function useAppResume(onResume: () => void): void {
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible") onResume();
    }

    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [onResume]);
}
