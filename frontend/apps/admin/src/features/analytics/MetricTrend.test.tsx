import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MetricTrend } from "./MetricTrend";

const asPercent = (magnitude: number) => `${Math.round(magnitude * 100)}%`;

describe("MetricTrend", () => {
  it("colours a good movement success and shows its magnitude", () => {
    const { container } = render(
      <MetricTrend delta={{ value: 0.12, isGood: true }} format={asPercent} />,
    );
    const span = container.firstElementChild;

    expect(span?.className).toContain("text-success-fg");
    expect(span?.textContent).toContain("▲");
    expect(span?.textContent).toContain("12%");
  });

  it("colours a BAD movement danger even when the number rose — semantic, not directional", () => {
    // A rising cancellation rate is up-and-bad: the arrow points up, the colour is danger.
    const { container } = render(
      <MetricTrend delta={{ value: 0.006, isGood: false }} format={asPercent} />,
    );
    const span = container.firstElementChild;

    expect(span?.className).toContain("text-danger-fg");
    expect(span?.textContent).toContain("▲");
  });

  it("points down for a negative delta", () => {
    const { container } = render(
      <MetricTrend delta={{ value: -0.02, isGood: false }} format={asPercent} />,
    );
    expect(container.textContent).toContain("▼");
  });

  it("shows an em dash for a zero delta rather than a coloured arrow", () => {
    const { container } = render(
      <MetricTrend delta={{ value: 0, isGood: true }} format={asPercent} />,
    );
    expect(container.textContent).toContain("—");
    expect(container.querySelector(".text-success-fg")).toBeNull();
    expect(container.querySelector(".text-danger-fg")).toBeNull();
  });
});
