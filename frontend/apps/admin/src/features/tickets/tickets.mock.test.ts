import { describe, expect, it } from "vitest";

import {
  fetchTicketDetailMock,
  fetchTicketsMock,
  reopenTicketMock,
  replyMock,
  resolveTicketMock,
} from "./tickets.mock";
import { TICKET_CATEGORIES, TICKET_SEGMENTS } from "./tickets.types";

describe("tickets mock — queue (§6.25)", () => {
  it("sorts safety to the top regardless of age", async () => {
    const open = await fetchTicketsMock(TICKET_SEGMENTS.open, "all");
    expect(open[0]?.category).toBe(TICKET_CATEGORIES.safety);
  });

  it("filters by segment", async () => {
    const resolved = await fetchTicketsMock(TICKET_SEGMENTS.resolved, "all");
    expect(resolved.length).toBeGreaterThan(0);
    expect(resolved.every((ticket) => ticket.status === TICKET_SEGMENTS.resolved)).toBe(true);
  });

  it("filters by category", async () => {
    const billing = await fetchTicketsMock(TICKET_SEGMENTS.open, TICKET_CATEGORIES.billing);
    expect(billing.every((ticket) => ticket.category === TICKET_CATEGORIES.billing)).toBe(true);
  });
});

describe("tickets mock — conversation (§6.26)", () => {
  it("appends a reply and moves the customer-facing preview forward", async () => {
    const updated = await replyMock(
      { ticketId: "TKT-244", text: "Refunding the fee now.", internal: false },
      "Tester",
    );
    expect(updated.messages.at(-1)?.text).toBe("Refunding the fee now.");
    expect(updated.lastMessagePreview).toBe("Refunding the fee now.");
  });

  it("keeps an internal note OUT of the customer-facing preview", async () => {
    const before = await fetchTicketDetailMock("TKT-250");
    const updated = await replyMock(
      { ticketId: "TKT-250", text: "Check the dispatch log.", internal: true },
      "Tester",
    );
    expect(updated.messages.at(-1)?.internal).toBe(true);
    expect(updated.lastMessagePreview).toBe(before.lastMessagePreview);
  });

  it("resolves with a reason, then reopens", async () => {
    const resolved = await resolveTicketMock(
      { ticketId: "TKT-255", reasonCode: "not_an_issue" },
      "Resolved.",
    );
    expect(resolved.status).toBe(TICKET_SEGMENTS.resolved);
    expect(resolved.resolutionReason).toBe("not_an_issue");

    const reopened = await reopenTicketMock("TKT-255", "Reopened.");
    expect(reopened.status).toBe(TICKET_SEGMENTS.open);
    expect(reopened.resolutionReason).toBeNull();
  });
});
