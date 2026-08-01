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
    <div
      className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:px-6 lg:px-8"
      aria-busy="true"
    >
      {[0, 1].map((section) => (
        <div key={section} className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((card) => (
              <div
                key={card}
                className="flex flex-col gap-2 overflow-hidden rounded-card border border-border bg-surface"
              >
                {/* Mirrors ServiceCard's 4:3 thumbnail, so loading does not visibly resize into data.
                    Inline `aspectRatio` is a plain numeric CSS value, not a token — the same
                    precedent AspectImage and MobileShell's safe-area insets already set. */}
                <Skeleton className="w-full rounded-none" style={{ aspectRatio: 4 / 3 }} />
                <div className="flex flex-col gap-2 p-4">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
