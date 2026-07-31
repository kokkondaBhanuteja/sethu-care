import { Skeleton } from "@sethu/ui-web";

/**
 * The today screen's loading state.
 *
 * A STANDALONE component, not a branch inside the body — a structural requirement of reviewing
 * states in Storybook: a skeleton reachable only by putting a query into a loading state can only
 * be storied by faking a transport, which is a mock wearing a different hat.
 *
 * Mirrors the real layout — a heading, then job cards — so the screen does not visibly jump when
 * data lands.
 */
export function TodaySkeleton() {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy="true">
      <Skeleton className="h-5 w-20" />
      {[0, 1].map((card) => (
        <div
          key={card}
          className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4"
        >
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}
