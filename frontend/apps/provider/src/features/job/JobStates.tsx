import { Skeleton } from "@sethu/ui-web";

/**
 * The one message for every auth failure on the `/j/:token` route — malformed, unknown, revoked,
 * expired or reassigned all look identical, matching the backend's own choice: telling an
 * unauthenticated caller which check failed lets them probe for live tokens.
 */
export function JobInvalidLink({ t }: { t: (key: string) => string }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6 text-center">
      <p className="text-base font-semibold text-ink">{t("list.empty")}</p>
      <p className="max-w-xs text-sm text-muted">{t("photos.error")}</p>
    </main>
  );
}

export function JobSkeleton() {
  return (
    <main className="flex min-h-dvh flex-col gap-4 bg-canvas p-4" aria-busy="true">
      <Skeleton className="h-6 w-52" />
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-12 w-full rounded-md" />
      <Skeleton className="h-14 w-full rounded-md" />
    </main>
  );
}
