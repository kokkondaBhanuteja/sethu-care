import {
  CUSTOMER_FLAGS,
  CUSTOMER_STATUSES,
  type CustomerProfile,
  type CustomerSummary,
} from "./customers.types";

// Deterministic mock customers until `/ops/customers*` lands. Each is a full profile; the list
// summaries are DERIVED from them (`toSummary`), so a row and its profile can never disagree.

/** Mask a full number the way the list must show it — "+91 •••••43210" (§6.23 privacy). */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return phone;
  return `+91 •••••${digits.slice(5)}`;
}

const PROFILES: readonly CustomerProfile[] = [
  {
    id: "CUST-4471",
    name: "Ravi Kumar",
    phone: "+91 98765 43210",
    email: "ravi.kumar@example.com",
    joinedAt: "2024-02-11T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [CUSTOMER_FLAGS.vip],
    stats: {
      totalBookings: 38,
      completedBookings: 35,
      cancelledBookings: 3,
      cancellationRate: 0.079,
      lifetimeValuePaise: 8_420_000,
      avgRatingGiven: 4.6,
    },
    walletBalancePaise: 25_000,
    addresses: [
      { id: "addr_1", label: "Home", line: "401, Aparna Cyber", area: "Kompally" },
      { id: "addr_2", label: "Office", line: "12, Cyber Towers", area: "Madhapur" },
    ],
    recentBookings: [
      { id: "BK-8804", reference: "#B-8804", service: "AC Repair", state: "Completed", slotAt: "2026-07-20T09:30:00.000Z", amountPaise: 89_900 },
      { id: "BK-8712", reference: "#B-8712", service: "Refrigerator", state: "Completed", slotAt: "2026-07-04T11:00:00.000Z", amountPaise: 149_900 },
      { id: "BK-8590", reference: "#B-8590", service: "Plumbing", state: "Cancelled", slotAt: "2026-06-21T14:00:00.000Z", amountPaise: 49_900 },
    ],
    tickets: [
      { id: "TKT-201", reference: "#T-201", subject: "Refund not received", status: "Resolved", openedAt: "2026-07-05T10:00:00.000Z" },
    ],
    paymentMethods: [
      { id: "pm_1", label: "UPI · ravi@okhdfc", isDefault: true },
      { id: "pm_2", label: "Card •••• 4242", isDefault: false },
    ],
    notes: [
      { id: "note_1", author: "Priya Sharma", text: "Long-standing customer, prefers morning slots.", createdAt: "2026-06-01T09:00:00.000Z" },
    ],
  },
  {
    id: "CUST-4460",
    name: "Anita Sharma",
    phone: "+91 90123 45678",
    email: "anita.sharma@example.com",
    joinedAt: "2025-01-19T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [],
    stats: {
      totalBookings: 12,
      completedBookings: 11,
      cancelledBookings: 1,
      cancellationRate: 0.083,
      lifetimeValuePaise: 1_240_000,
      avgRatingGiven: 4.8,
    },
    walletBalancePaise: 0,
    addresses: [{ id: "addr_1", label: "Home", line: "7, Lotus Villas", area: "Gachibowli" }],
    recentBookings: [
      { id: "BK-8817", reference: "#B-8817", service: "Plumbing", state: "En route", slotAt: "2026-07-20T16:00:00.000Z", amountPaise: 49_900 },
      { id: "BK-8321", reference: "#B-8321", service: "Electrical", state: "Completed", slotAt: "2026-06-18T10:00:00.000Z", amountPaise: 39_900 },
    ],
    tickets: [],
    paymentMethods: [{ id: "pm_1", label: "UPI · anita@oksbi", isDefault: true }],
    notes: [],
  },
  {
    id: "CUST-4390",
    name: "Meena Reddy",
    phone: "+91 99887 76655",
    email: "meena.reddy@example.com",
    joinedAt: "2024-09-02T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [CUSTOMER_FLAGS.highCancellation],
    stats: {
      totalBookings: 20,
      completedBookings: 12,
      cancelledBookings: 8,
      cancellationRate: 0.4,
      lifetimeValuePaise: 1_980_000,
      avgRatingGiven: 3.9,
    },
    walletBalancePaise: 50_000,
    addresses: [{ id: "addr_1", label: "Home", line: "22, Silver Oak", area: "Miyapur" }],
    recentBookings: [
      { id: "BK-8809", reference: "#B-8809", service: "Electrical", state: "In progress", slotAt: "2026-07-20T14:15:00.000Z", amountPaise: 39_900 },
      { id: "BK-8688", reference: "#B-8688", service: "AC Repair", state: "Cancelled", slotAt: "2026-07-01T12:00:00.000Z", amountPaise: 89_900 },
    ],
    tickets: [
      { id: "TKT-244", reference: "#T-244", subject: "Frequent cancellations query", status: "Open", openedAt: "2026-07-18T09:00:00.000Z" },
    ],
    paymentMethods: [{ id: "pm_1", label: "Card •••• 1121", isDefault: true }],
    notes: [],
  },
  {
    id: "CUST-4302",
    name: "Arun Teja",
    phone: "+91 91234 00099",
    email: "arun.teja@example.com",
    joinedAt: "2023-11-15T08:00:00.000Z",
    status: CUSTOMER_STATUSES.blocked,
    flags: [CUSTOMER_FLAGS.blocked, CUSTOMER_FLAGS.multipleComplaints],
    stats: {
      totalBookings: 15,
      completedBookings: 9,
      cancelledBookings: 6,
      cancellationRate: 0.4,
      lifetimeValuePaise: 1_560_000,
      avgRatingGiven: 2.4,
    },
    walletBalancePaise: 0,
    addresses: [{ id: "addr_1", label: "Home", line: "5, Green Meadows", area: "Secunderabad" }],
    recentBookings: [
      { id: "BK-8410", reference: "#B-8410", service: "Washing Machine", state: "Completed", slotAt: "2026-06-10T10:00:00.000Z", amountPaise: 59_900 },
    ],
    tickets: [
      { id: "TKT-198", reference: "#T-198", subject: "Provider behaviour complaint", status: "Resolved", openedAt: "2026-05-22T09:00:00.000Z" },
    ],
    paymentMethods: [{ id: "pm_1", label: "UPI · arun@okaxis", isDefault: true }],
    notes: [
      { id: "note_1", author: "Ravi Kumar", text: "Blocked after repeated abusive calls to providers.", createdAt: "2026-06-15T09:00:00.000Z" },
    ],
  },
  {
    id: "CUST-4288",
    name: "Priya Nair",
    phone: "+91 98111 22233",
    email: "priya.nair@example.com",
    joinedAt: "2024-06-30T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [CUSTOMER_FLAGS.repeatedRefunds, CUSTOMER_FLAGS.paymentFailures],
    stats: {
      totalBookings: 18,
      completedBookings: 15,
      cancelledBookings: 3,
      cancellationRate: 0.167,
      lifetimeValuePaise: 2_140_000,
      avgRatingGiven: 4.1,
    },
    walletBalancePaise: 15_000,
    addresses: [{ id: "addr_1", label: "Home", line: "18, Palm Grove", area: "Kondapur" }],
    recentBookings: [
      { id: "BK-8790", reference: "#B-8790", service: "Refrigerator", state: "Completed", slotAt: "2026-07-19T11:00:00.000Z", amountPaise: 149_900 },
      { id: "BK-8655", reference: "#B-8655", service: "AC Repair", state: "Completed", slotAt: "2026-06-28T09:30:00.000Z", amountPaise: 89_900 },
    ],
    tickets: [
      { id: "TKT-233", reference: "#T-233", subject: "Payment failed twice", status: "Pending", openedAt: "2026-07-16T09:00:00.000Z" },
    ],
    paymentMethods: [{ id: "pm_1", label: "Card •••• 7788", isDefault: true }],
    notes: [],
  },
];

export const CUSTOMER_PROFILES: Record<string, CustomerProfile> = Object.fromEntries(
  PROFILES.map((profile) => [profile.id, profile]),
);

/** The list row for a profile — masked phone, the loud flags, the money as paise (§6.23). */
export function toSummary(profile: CustomerProfile): CustomerSummary {
  return {
    id: profile.id,
    name: profile.name,
    maskedPhone: maskPhone(profile.phone),
    totalBookings: profile.stats.totalBookings,
    lifetimeValuePaise: profile.stats.lifetimeValuePaise,
    joinedAt: profile.joinedAt,
    status: profile.status,
    flags: profile.flags,
  };
}

export const CUSTOMER_SUMMARIES: readonly CustomerSummary[] = PROFILES.map(toSummary);
