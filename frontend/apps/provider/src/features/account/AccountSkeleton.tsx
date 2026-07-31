import { Skeleton } from "@sethu/ui-web";

/**
 * The account screen's loading state — mirrors TodaySkeleton.tsx's reasoning: a STANDALONE
 * component, not a branch inside the body, so Storybook can review it without a query in flight.
 *
 * Mirrors the real layout — the cash card, then a couple of clearing-log rows — so the screen does
 * not visibly jump when the cash read lands.
 */
export function AccountSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4" aria-busy="true">
      <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-full" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-28" />
        {[0, 1].map((row) => (
          <div key={row} className="rounded-card border border-border bg-surface p-3">
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
