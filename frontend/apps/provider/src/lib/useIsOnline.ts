import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getSnapshot(): boolean {
  return window.navigator.onLine;
}

function getServerSnapshot(): boolean {
  return true;
}

/**
 * Network connectivity, for the one screen where offline is genuinely blocking: sign-in.
 *
 * Mirrors apps/admin/src/features/auth/useIsOnline.ts exactly — same reasoning applies here. A
 * technician standing in a stairwell with no signal who taps "Send code" gets a generic failure
 * after a round trip; telling them up front, and disabling the button, is the honest version of the
 * same information. The rest of this app already degrades through the existing read path
 * (`QueryBoundary`/`ErrorState`, `lib/errorCopy.ts`'s `network`/`timeout` entries render the same
 * `offline.banner` copy) and the write path (a failed mutation surfaces via the app-wide
 * `MutationCache` toast, `lib/queryClient.ts`) — sign-in is the one place neither of those exists yet,
 * because there is no query or mutation in flight until the technician submits.
 *
 * Promote to a shared location if a second screen needs it — today only sign-in does.
 */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
