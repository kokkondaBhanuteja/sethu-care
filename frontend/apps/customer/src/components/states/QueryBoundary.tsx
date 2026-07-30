import type { ReactNode } from "react";
import { normalizeError } from "@sethu/api-client";

import { ErrorState } from "./ErrorState";

export interface QueryBoundaryProps {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  /** True when the request succeeded and returned nothing. */
  isEmpty?: boolean;
  /** The screen's own skeleton — a props-driven component, so Storybook can render it alone. */
  skeleton: ReactNode;
  /** The screen's own empty state, for the same reason. */
  empty?: ReactNode;
  onRetry?: (() => void) | undefined;
  children: ReactNode;
}

/**
 * The four data states, implemented once: loading, error, empty, data.
 *
 * Order matters and is not arbitrary. Error is checked BEFORE empty, because a failed request has no
 * rows either — and "nothing here yet" in place of "we couldn't reach the server" tells the customer
 * their bookings are gone when they are simply unreachable.
 *
 * `skeleton` and `empty` are passed in rather than generic, so each screen ships its own shape and
 * both are standalone components Storybook can render without a transport. That is a structural
 * requirement of reviewing states in Storybook, not a style preference.
 */
export function QueryBoundary({
  isLoading,
  isError,
  error,
  isEmpty = false,
  skeleton,
  empty,
  onRetry,
  children,
}: QueryBoundaryProps) {
  if (isLoading) return <>{skeleton}</>;
  if (isError) {
    // The fallback message is empty because ErrorState never renders `message` — it keys its copy off
    // `code` so nothing English reaches a Hindi or Telugu screen. normalizeError is still needed for
    // the `code` and `retryable` it derives.
    return <ErrorState error={normalizeError(error, "")} onRetry={onRetry} />;
  }
  if (isEmpty && empty) return <>{empty}</>;
  return <>{children}</>;
}
