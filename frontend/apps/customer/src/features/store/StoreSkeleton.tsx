import { Skeleton } from "@sethu/ui-web";

/**
 * The store browse screen's loading state — a STANDALONE component, mirroring
 * ../catalog/CatalogSkeleton for the same structural reason: a skeleton reachable only by putting a
 * query into a loading state can only be storied by faking a transport, which is a mock wearing a
 * different hat.
 */
export function StoreSkeleton() {
  return (
    <div
      className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-3 lg:px-8"
      aria-busy="true"
    >
      {[0, 1, 2, 3, 5].map((card) => (
        <div
          key={card}
          className="flex flex-col gap-2 overflow-hidden rounded-card border border-border bg-surface"
        >
          <Skeleton className="w-full rounded-none" style={{ aspectRatio: 4 / 3 }} />
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}
