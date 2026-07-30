import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";

import { ErrorState } from "./ErrorState";

// Switch the toolbar to हिन्दी on any of these. Every word must change — nothing English may survive,
// which is exactly what would happen if this component rendered `error.message` (the server's
// statusText). That is the bug these stories exist to make visible.
const meta = {
  title: "States/ErrorState",
  component: ErrorState,
  parameters: { layout: "centered" },
} satisfies Meta<typeof ErrorState>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Offline: the most common failure by far on mobile data, and the one with the clearest advice. */
export const Network: Story = {
  args: {
    error: apiError(API_ERROR_CODES.network, "Failed to fetch"),
    onRetry: () => {},
  },
};

export const NotFound: Story = {
  args: {
    error: apiError(API_ERROR_CODES.notFound, "Not Found", { status: 404 }),
    onRetry: () => {},
  },
};

/**
 * A 403 is NOT retryable, so no Retry button appears even though `onRetry` was passed. A retry
 * affordance on a permission failure is a button that can never succeed, and tapping it twice teaches
 * the customer the app is broken rather than that the answer is no.
 */
export const Forbidden: Story = {
  args: {
    error: apiError(API_ERROR_CODES.forbidden, "Forbidden", { status: 403 }),
    onRetry: () => {},
  },
};

/** A server fault IS retryable — the same request may well work a second later. */
export const ServerFault: Story = {
  args: {
    error: apiError(API_ERROR_CODES.server, "Internal Server Error", { status: 500 }),
    onRetry: () => {},
  },
};

/**
 * A code with no bespoke copy falls back to the generic sentence. It must NOT fall back to
 * `error.message` — here that is deliberately raw English, to show what would leak.
 */
export const UnmappedCode: Story = {
  args: {
    error: apiError(API_ERROR_CODES.unknown, "Unprocessable Entity"),
    onRetry: () => {},
  },
};

/** No retry handler: the read is not repeatable, so the state is informational only. */
export const WithoutRetry: Story = {
  args: { error: apiError(API_ERROR_CODES.server, "Internal Server Error", { status: 500 }) },
};
