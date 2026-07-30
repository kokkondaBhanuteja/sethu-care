import { Skeleton } from "@sethu/ui-web";

/**
 * The browse screen's loading state.
 *
 * A STANDALONE component, not a branch inside the body. That is a structural requirement of reviewing
 * states in Storybook: a skeleton reachable only by putting a query into a loading state can only be
 * storied by faking a transport, which is a mock wearing a different hat.
 *
 * It mirrors the real layout — section heading, then cards — so the screen does not visibly jump when
 * data lands. A spinner would be less work and would make every load feel like a reload.
 */
export function CatalogSkeleton() {
  return (
    <div className="flex flex-col gap-6 p-4" aria-busy="true">
      {[0, 1].map((section) => (
        <div key={section} className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          {[0, 1].map((card) => (
            <div
              key={card}
              className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4"
            >
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
