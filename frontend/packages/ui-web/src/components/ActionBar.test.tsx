import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ActionBar } from "./ActionBar";

describe("ActionBar", () => {
  it("renders the caption above the single action", () => {
    render(
      <ActionBar caption="Total ₹599">
        <button>Confirm booking</button>
      </ActionBar>,
    );
    expect(screen.getByText("Total ₹599")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm booking" })).toBeInTheDocument();
  });

  it("renders no caption row when none is given", () => {
    render(
      <ActionBar>
        <button>Confirm booking</button>
      </ActionBar>,
    );
    expect(screen.queryByText("Total ₹599")).not.toBeInTheDocument();
  });

  // Pins the platform-adaptive bottom chrome (Step 8b) against the specific defect it exists to
  // prevent: the default ("web") treatment must keep the hairline border Storybook and the E2E harness
  // assert against. Would fail if the border were dropped unconditionally.
  it("keeps the hairline border on the default web treatment", () => {
    render(
      <ActionBar>
        <button>Confirm</button>
      </ActionBar>,
    );
    const bar = screen.getByRole("button").parentElement;
    expect(bar).toHaveClass("border-t", "border-border");
    expect(bar).toHaveStyle({ paddingBottom: "calc(var(--safe-bottom) + 0.75rem)" });
  });

  // Would fail if Android fell back to the web padding formula (the exact regression commit 79ab116
  // fixed for the admin console's native tab bar), or if the border were left in place.
  it("drops the hairline border and adds extra bottom clearance on Android", () => {
    render(
      <ActionBar platform="android">
        <button>Confirm</button>
      </ActionBar>,
    );
    const bar = screen.getByRole("button").parentElement;
    expect(bar).not.toHaveClass("border-t");
    expect(bar).toHaveStyle({ paddingBottom: "calc(var(--safe-bottom) + 1.5rem)" });
  });

  // Would fail if iOS rendered the same opaque surface as "web" — the whole point is that scrolling
  // content underneath reads as depth, which an opaque background cannot produce.
  it("gives iOS a translucent, blurred surface instead of an opaque one", () => {
    render(
      <ActionBar platform="ios">
        <button>Confirm</button>
      </ActionBar>,
    );
    const bar = screen.getByRole("button").parentElement;
    expect(bar).toHaveClass("bg-surface/80", "backdrop-blur-md");
    expect(bar).not.toHaveClass("bg-surface");
    expect(bar).not.toHaveClass("border-t");
    expect(bar).toHaveStyle({ paddingBottom: "calc(var(--safe-bottom) + 0.75rem)" });
  });
});
