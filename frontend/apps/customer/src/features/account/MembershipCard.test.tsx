// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { initI18n } from "@sethu/i18n";

import { activeMembership, lapsedMembership } from "./account.fixtures";
import { MembershipCard } from "./MembershipCard";

// Storybook renders the same fixtures for human review; this file pins the same invariants as an
// automated regression check that runs on every commit, not just on request.
initI18n("en");

afterEach(() => {
  cleanup();
});

describe("MembershipCard", () => {
  // THE test this component exists for. A non-member (or a read that hasn't resolved, or one that
  // failed — `useSubscription` collapses all three to `membership: null`) must see NOTHING: no card,
  // no skeleton shape, no hint that a plan concept exists. FAILS AGAINST an implementation that
  // renders an empty-but-present card (a bordered box with no text) instead of returning null
  // outright — asserting `container.firstChild` is null catches that, where checking only
  // `queryByText(planName)` would not.
  it("renders nothing for a non-member", () => {
    const { container } = render(<MembershipCard membership={null} />);

    expect(container.firstChild).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("shows the plan name, discount percentage and valid-until date for a member", () => {
    const { getByText } = render(<MembershipCard membership={activeMembership} />);

    expect(getByText("Landlord Partner")).toBeTruthy();
    expect(getByText("20% off every booking")).toBeTruthy();
    expect(getByText("Valid until 31 Mar 2027")).toBeTruthy();
  });

  // A lapsed subscription is not an error state (design doc: "the Account screen states what is true
  // and stops"). Rendered exactly like an active one — no warning, no "expired" label, no nag — even
  // though the real API never actually sends this shape. FAILS AGAINST an implementation that adds
  // its own `validUntil < now` check and a warning branch: that branch would fire here and this test
  // would find the warning text it explicitly asserts is absent.
  it("renders a past valid-until date the same way as a current one, with no warning", () => {
    const { getByText, queryByText } = render(<MembershipCard membership={lapsedMembership} />);

    expect(getByText("Hostel Partner")).toBeTruthy();
    expect(getByText("Valid until 31 Jan 2026")).toBeTruthy();
    expect(queryByText(/expired/i)).toBeNull();
    expect(queryByText(/renew/i)).toBeNull();
  });
});
