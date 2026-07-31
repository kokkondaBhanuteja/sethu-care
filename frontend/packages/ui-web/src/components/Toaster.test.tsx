import { act, cleanup, render, screen, waitForElementToBeRemoved } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Toaster } from "./Toaster";
import { queueToast, useToastQueue } from "../lib/toastQueue";

// The workspace vitest setup registers no RTL auto-cleanup (no `globals: true`), so unmount
// explicitly — a stale open overlay would otherwise leak `pointer-events: none` across tests.
afterEach(cleanup);

// The queue is a module-level singleton (that is the whole point — see toastQueue.ts's file
// comment), so tests must reset it themselves or one test's toasts leak into the next.
beforeEach(() => {
  useToastQueue.setState({ toasts: [] });
});

function renderToaster() {
  return render(<Toaster dismissLabel="Dismiss" bottomOffsetRem={1} />);
}

describe("Toaster", () => {
  it("shows a queued toast inside the polite live region", () => {
    // Fails on a revert that stops the component from subscribing to the queue, or that stops
    // rendering `toast.title` at all.
    const { container } = renderToaster();
    act(() => {
      queueToast({ title: "Payment failed", tone: "danger", durationMs: 0 });
    });
    const toastTitle = screen.getByText("Payment failed");
    expect(toastTitle).toBeInTheDocument();
    expect(container.querySelector('[aria-live="polite"]')).toContainElement(toastTitle);
  });

  it("auto-dismisses after its duration", async () => {
    // Fails on a revert that drops the row's auto-dismiss `useEffect`/`setTimeout` — the toast
    // would then sit on screen forever, exactly the "outcome for the wrong reason" failure mode a
    // pure "it builds" check would miss.
    renderToaster();
    act(() => {
      queueToast({ title: "Sync failed", tone: "info", durationMs: 30 });
    });
    expect(screen.getByText("Sync failed")).toBeInTheDocument();
    await waitForElementToBeRemoved(() => screen.queryByText("Sync failed"));
  });

  it("dismisses via the labelled dismiss button", async () => {
    // Fails on a revert that breaks the button's onClick -> store.dismiss wiring, or that stops
    // threading `dismissLabel` through to the accessible name.
    renderToaster();
    act(() => {
      queueToast({ title: "Upload failed", tone: "danger", durationMs: 0 });
    });
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Upload failed")).not.toBeInTheDocument();
  });

  it("stacks multiple queued toasts, dropping the oldest once a fourth arrives", () => {
    // Fails on a revert that keeps only the latest toast (the admin app's own toast intentionally
    // does this — "one at a time" — which is exactly the behaviour promoting THAT store here would
    // silently regress into) or that removes the three-toast cap entirely.
    renderToaster();
    act(() => {
      queueToast({ title: "First", tone: "danger", durationMs: 0 });
      queueToast({ title: "Second", tone: "danger", durationMs: 0 });
      queueToast({ title: "Third", tone: "danger", durationMs: 0 });
      queueToast({ title: "Fourth", tone: "danger", durationMs: 0 });
    });
    expect(screen.queryByText("First")).not.toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.getByText("Third")).toBeInTheDocument();
    expect(screen.getByText("Fourth")).toBeInTheDocument();
  });

  it("renders nothing when the queue is empty", () => {
    // Fails on a revert that drops the `toasts.length === 0` early return, which would leave a
    // permanently-mounted (if empty) `aria-live` region in every shell.
    const { container } = renderToaster();
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps the icon and title in text-ink, tinting only the border and background by tone", () => {
    // Fails on a revert that lets toastVariants' tone-tinted `text-{tone}-fg` leak onto the icon
    // or title, which is exactly what shipped here undetected the first time: both apps' original
    // Toaster always rendered these in neutral ink, never tone-coloured.
    const { container } = renderToaster();
    act(() => {
      queueToast({ title: "Payment failed", tone: "danger", durationMs: 0 });
    });
    const icon = container.querySelector("svg");
    expect(icon).toHaveClass("text-ink");
    expect(screen.getByText("Payment failed")).toHaveClass("text-ink");
  });
});
