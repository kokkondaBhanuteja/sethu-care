import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import {
  DRAG_DISMISS_THRESHOLD_PX,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  shouldDismissFromDrag,
} from "./Sheet";

// The workspace vitest setup registers no RTL auto-cleanup (no `globals: true`), so unmount
// explicitly — a stale open overlay would otherwise leak `pointer-events: none` across tests.
afterEach(cleanup);

function renderSheet(side: "right" | "left" | "bottom", enableDragDismiss = false) {
  return render(
    <Sheet>
      <SheetTrigger>Filters</SheetTrigger>
      <SheetContent side={side} enableDragDismiss={enableDragDismiss}>
        <SheetHeader>
          <SheetTitle>Filter bookings</SheetTitle>
          <SheetDescription>Narrow the list by status.</SheetDescription>
        </SheetHeader>
      </SheetContent>
    </Sheet>,
  );
}

/** Drags the grab handle down by `totalDeltaY` px in one gesture. */
function dragHandle(handle: Element, totalDeltaY: number) {
  fireEvent.pointerDown(handle, { clientY: 0 });
  fireEvent.pointerMove(handle, { clientY: totalDeltaY });
  fireEvent.pointerUp(handle, { clientY: totalDeltaY });
}

describe("Sheet", () => {
  it("opens from the trigger as an accessible dialog named by its title", async () => {
    renderSheet("right");
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(await screen.findByRole("dialog", { name: "Filter bookings" })).toBeInTheDocument();
  });

  it("rounds the top edge for the mobile bottom sheet", async () => {
    renderSheet("bottom");
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(await screen.findByRole("dialog")).toHaveClass("rounded-t-card");
  });

  it("closes via the labelled X button", async () => {
    renderSheet("right");
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // enableDragDismiss defaults to false so an existing bottom sheet (the admin console's own, which
  // supplies its own decorative grabber) never gains a second handle it did not ask for.
  //
  // Would this fail if reverted? Yes — a version that always rendered a grab handle for side="bottom"
  // (tying it to the side rather than to its own opt-in prop) would find one here.
  it("renders no grab handle by default", async () => {
    renderSheet("bottom");
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const dialog = await screen.findByRole("dialog");
    // Radix portals SheetContent to a sibling of RTL's own `container`, so the handle (or its
    // absence) is queried through the dialog element itself, not `container.querySelector`.
    expect(dialog.querySelector('div[aria-hidden="true"]')).not.toBeInTheDocument();
  });

  // Would this fail if reverted? Yes — if enableDragDismiss were removed or defaulted differently,
  // this handle would not exist to find.
  it("renders a grab handle when drag-dismiss is enabled", async () => {
    renderSheet("bottom", true);
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector('div[aria-hidden="true"]')).toBeInTheDocument();
  });

  // Would this fail if reverted? Yes — a version whose pointer handlers never call the close ref
  // (e.g. only updating the transform, with no threshold check) would leave the dialog open here.
  it("dismisses on a drag past the threshold", async () => {
    renderSheet("bottom", true);
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const dialog = await screen.findByRole("dialog");

    const handle = dialog.querySelector('div[aria-hidden="true"]');
    if (!handle) throw new Error("Expected the drag handle to be in the document.");
    dragHandle(handle, DRAG_DISMISS_THRESHOLD_PX + 1);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // Would this fail if reverted? Yes — a version that dismissed on ANY downward drag (dropping the
  // threshold check entirely) would close the dialog here, where a real user is still mid-gesture.
  it("does not dismiss on a drag under the threshold", async () => {
    renderSheet("bottom", true);
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const dialog = await screen.findByRole("dialog");

    const handle = dialog.querySelector('div[aria-hidden="true"]');
    if (!handle) throw new Error("Expected the drag handle to be in the document.");
    dragHandle(handle, DRAG_DISMISS_THRESHOLD_PX - 1);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("shouldDismissFromDrag", () => {
  // Would this fail if reverted? Yes — a version comparing with `>=` would already agree here, but a
  // version using `<` (an inverted comparison) would return true.
  it("stays open exactly at the threshold", () => {
    expect(shouldDismissFromDrag(DRAG_DISMISS_THRESHOLD_PX)).toBe(false);
  });

  // Would this fail if reverted? Yes — an inverted comparison (`<` instead of `>`) would return false.
  it("dismisses past the threshold", () => {
    expect(shouldDismissFromDrag(DRAG_DISMISS_THRESHOLD_PX + 1)).toBe(true);
  });

  // Would this fail if reverted? Yes — a version that ignored the custom threshold argument (always
  // comparing against the default) would return false here.
  it("honours a custom threshold", () => {
    expect(shouldDismissFromDrag(10, 5)).toBe(true);
  });
});
