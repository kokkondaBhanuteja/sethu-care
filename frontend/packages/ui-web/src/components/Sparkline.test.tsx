import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Sparkline } from "./Sparkline";

describe("Sparkline", () => {
  it("renders a labelled image with a polyline through every point", () => {
    const { container } = render(<Sparkline values={[1, 5, 3, 8]} label="Bookings, last 7 days" />);

    expect(screen.getByRole("img", { name: "Bookings, last 7 days" })).toBeInTheDocument();
    const polyline = container.querySelector("polyline");
    expect(polyline).not.toBeNull();
    // Four points → four "x,y" pairs.
    expect(polyline?.getAttribute("points")?.trim().split(/\s+/)).toHaveLength(4);
  });

  it("normalises to its own range — the max sits at the top, the min at the bottom", () => {
    const { container } = render(<Sparkline values={[10, 20]} label="Two points" />);
    const yCoordinates = (container.querySelector("polyline")?.getAttribute("points") ?? "")
      .trim()
      .split(/\s+/)
      .map((pair) => Number(pair.split(",")[1]));

    expect(yCoordinates).toHaveLength(2);
    // The NaN defaults keep the destructured values typed as numbers under noUncheckedIndexedAccess;
    // a short array would fail the comparison rather than pass silently.
    const [lowerValueY = NaN, higherValueY = NaN] = yCoordinates;

    // Lower value (10) → larger y (further down); higher value (20) → smaller y (further up).
    expect(lowerValueY).toBeGreaterThan(higherValueY);
  });

  it("renders nothing when there is no trend to draw (fewer than two points)", () => {
    const { container } = render(<Sparkline values={[7]} label="Single point" />);
    expect(container.firstChild).toBeNull();
  });
});
