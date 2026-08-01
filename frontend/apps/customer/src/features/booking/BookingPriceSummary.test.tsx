// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { initI18n } from "@sethu/i18n";

import { BookingPriceSummary } from "./BookingPriceSummary";

initI18n("en");

afterEach(() => {
  cleanup();
});

describe("BookingPriceSummary", () => {
  // THE test this component exists for: when the two amounts are equal (a non-member, always —
  // ConfirmScreen guarantees this by construction), there must be no struck-through element in the
  // tree at all, not merely one hidden by styling. FAILS AGAINST an implementation that always
  // renders the list-price span and hides it with CSS when equal: `container.querySelector` would
  // still find it, and this asserts it does not exist.
  it("renders a single total with no strikethrough element when listPaise equals totalPaise", () => {
    const { container, getByText } = render(
      <BookingPriceSummary listPaise={59900} totalPaise={59900} />,
    );

    expect(getByText("₹599.00")).toBeTruthy();
    expect(container.querySelector(".line-through")).toBeNull();
  });

  it("renders the struck-through list price above the discounted total when they differ", () => {
    const { container, getByText } = render(
      <BookingPriceSummary listPaise={59900} totalPaise={50915} />,
    );

    expect(getByText("₹599.00")).toBeTruthy();
    expect(getByText("₹509.15")).toBeTruthy();
    expect(container.querySelector(".line-through")?.textContent).toBe("₹599.00");
  });

  it("renders a fully-discounted (zero) total with the list price still struck through", () => {
    const { container, getByText } = render(
      <BookingPriceSummary listPaise={59900} totalPaise={0} />,
    );

    expect(getByText("₹0.00")).toBeTruthy();
    expect(container.querySelector(".line-through")?.textContent).toBe("₹599.00");
  });
});
