import { Skeleton } from "@sethu/ui-web";

// CONTENT ONLY — no outer `<main>`/page chrome here. `JobScreen` (which renders these) is mounted
// in two different shells: a bare `<main>` for the break-glass route and `pages/JobPage.tsx`'s
// `MobileShell` for the session route. Owning page-level chrome here would either double up inside
// `MobileShell`'s own `<main>` or be missing one for break-glass — the wrapper is each call site's
// job, not this component's.

/**
 * The one message for every auth failure on the `/j/:token` route — malformed, unknown, revoked,
 * expired or reassigned all look identical, matching the backend's own choice: telling an
 * unauthenticated caller which check failed lets them probe for live tokens.
 */
export function JobInvalidLink({ t }: { t: (key: string) => string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-base font-semibold text-ink">{t("list.empty")}</p>
      <p className="max-w-xs text-sm text-muted">{t("photos.error")}</p>
    </div>
  );
}

export function JobSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4" aria-busy="true">
      <Skeleton className="h-6 w-52" />
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-12 w-full rounded-md" />
      <Skeleton className="h-14 w-full rounded-md" />
    </div>
  );
}
