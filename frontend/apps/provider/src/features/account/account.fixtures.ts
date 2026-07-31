import type { CashPosition } from "./account.types";

// POST-MAPPER fixtures: already in the screen's own shape, imported by STORIES ONLY — mirrors
// today.fixtures.ts's own comment. A wire-shaped fixture would need the mapper to run to be useful,
// which makes a story depend on the transport layer it is supposed to be independent of.

export const cashWithNoDeposits: CashPosition = {
  outstandingLabel: "₹0.00",
  collectedLabel: "₹0.00",
  depositedLabel: "₹0.00",
  deposits: [],
};

export const cashWithDeposits: CashPosition = {
  outstandingLabel: "₹1,240.00",
  collectedLabel: "₹4,860.00",
  depositedLabel: "₹3,620.00",
  deposits: [
    {
      bookingId: "booking-geyser-install",
      amountLabel: "₹1,200.00",
      depositedAt: "29 Jul 2026",
      // A real second party — an admin, distinct from the technician's own name.
      receivedByName: "Anitha Rao",
    },
    {
      bookingId: "booking-fridge-repair",
      amountLabel: "₹2,420.00",
      depositedAt: "27 Jul 2026",
      // A self-deposit: the backend already blanks `received_by_name` for this case
      // (`ListTechnicianDeposits`, server-side, by id) before this feature's mapper ever sees it.
      // Deliberately shown as null so the story exercises the same rendering path a real
      // self-deposit takes — see ClearingLog.tsx's own comment on why this renders identically to
      // "nobody on record".
      receivedByName: null,
    },
  ],
};
