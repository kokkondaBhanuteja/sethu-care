import {
  CUSTOMER_FLAGS,
  CUSTOMER_STATUSES,
  type CustomerProfile,
  type CustomerSummary,
} from "./customers.types";

// Deterministic mock customers for dev and the designed-state walks. Each is a full profile; the
// list summaries are DERIVED from them (`toSummary`), so a row and its profile can never disagree.
// The shape is exactly what `/ops/customers*` serves — no wallet, notes, payment instruments or
// tickets — so nothing here can render on a screen the real branch could not fill.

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
    joinedAt: "2024-02-11T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [CUSTOMER_FLAGS.vip],
    stats: {
      totalBookings: 38,
      completedBookings: 35,
      cancelledBookings: 3,
      cancellationRate: 0.079,
      lifetimeValuePaise: 8_420_000,
      refundsPaise: 0,
      avgRatingGiven: 4.6,
    },
    addresses: [
      { id: "addr_1", label: "Home", line: "401, Aparna Cyber", area: "Kompally" },
      { id: "addr_2", label: "Office", line: "12, Cyber Towers", area: "Madhapur" },
    ],
    recentBookings: [
      {
        id: "BK-8804",
        reference: "#B-8804",
        service: "AC Repair",
        state: "Completed",
        slotAt: "2026-07-20T09:30:00.000Z",
        amountPaise: 89_900,
      },
      {
        id: "BK-8712",
        reference: "#B-8712",
        service: "Refrigerator",
        state: "Completed",
        slotAt: "2026-07-04T11:00:00.000Z",
        amountPaise: 149_900,
      },
      {
        id: "BK-8590",
        reference: "#B-8590",
        service: "Plumbing",
        state: "Cancelled",
        slotAt: "2026-06-21T14:00:00.000Z",
        amountPaise: 49_900,
      },
    ],
    version: 0,
    // A live example of the quiet subscription (§ the design doc) — a high-volume VIP ops has
    // already closed a deal with, valid through the end of next year.
    subscription: {
      hasSubscription: true,
      isCurrentlyActive: true,
      planId: "plan_hostel",
      planName: "Hostel Partner",
      discountBps: 1000,
      startsAt: "2026-06-01T08:00:00.000Z",
      endsAt: "2026-08-30T18:29:59.000Z",
      note: "Closing the Sunrise Hostel deal.",
      version: 0,
    },
  },
  {
    id: "CUST-4460",
    name: "Anita Sharma",
    phone: "+91 90123 45678",
    joinedAt: "2025-01-19T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [],
    stats: {
      totalBookings: 12,
      completedBookings: 11,
      cancelledBookings: 1,
      cancellationRate: 0.083,
      lifetimeValuePaise: 1_240_000,
      refundsPaise: 0,
      avgRatingGiven: 4.8,
    },
    addresses: [{ id: "addr_1", label: "Home", line: "7, Lotus Villas", area: "Gachibowli" }],
    recentBookings: [
      {
        id: "BK-8817",
        reference: "#B-8817",
        service: "Plumbing",
        state: "En route",
        slotAt: "2026-07-20T16:00:00.000Z",
        amountPaise: 49_900,
      },
      {
        id: "BK-8321",
        reference: "#B-8321",
        service: "Electrical",
        state: "Completed",
        slotAt: "2026-06-18T10:00:00.000Z",
        amountPaise: 39_900,
      },
    ],
    version: 0,
    subscription: { hasSubscription: false, isCurrentlyActive: false },
  },
  {
    id: "CUST-4390",
    name: "Meena Reddy",
    phone: "+91 99887 76655",
    joinedAt: "2024-09-02T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [CUSTOMER_FLAGS.highCancellation],
    stats: {
      totalBookings: 20,
      completedBookings: 12,
      cancelledBookings: 8,
      cancellationRate: 0.4,
      lifetimeValuePaise: 1_980_000,
      refundsPaise: 0,
      avgRatingGiven: 3.9,
    },
    addresses: [{ id: "addr_1", label: "Home", line: "22, Silver Oak", area: "Miyapur" }],
    recentBookings: [
      {
        id: "BK-8809",
        reference: "#B-8809",
        service: "Electrical",
        state: "In progress",
        slotAt: "2026-07-20T14:15:00.000Z",
        amountPaise: 39_900,
      },
      {
        id: "BK-8688",
        reference: "#B-8688",
        service: "AC Repair",
        state: "Cancelled",
        slotAt: "2026-07-01T12:00:00.000Z",
        amountPaise: 89_900,
      },
    ],
    version: 0,
    subscription: { hasSubscription: false, isCurrentlyActive: false },
  },
  {
    id: "CUST-4302",
    name: "Arun Teja",
    phone: "+91 91234 00099",
    joinedAt: "2023-11-15T08:00:00.000Z",
    status: CUSTOMER_STATUSES.blocked,
    flags: [CUSTOMER_FLAGS.blocked, CUSTOMER_FLAGS.highCancellation],
    stats: {
      totalBookings: 15,
      completedBookings: 9,
      cancelledBookings: 6,
      cancellationRate: 0.4,
      lifetimeValuePaise: 1_560_000,
      refundsPaise: 0,
      avgRatingGiven: 2.4,
    },
    addresses: [{ id: "addr_1", label: "Home", line: "5, Green Meadows", area: "Secunderabad" }],
    recentBookings: [
      {
        id: "BK-8410",
        reference: "#B-8410",
        service: "Washing Machine",
        state: "Completed",
        slotAt: "2026-06-10T10:00:00.000Z",
        amountPaise: 59_900,
      },
    ],
    version: 0,
    subscription: { hasSubscription: false, isCurrentlyActive: false },
  },
  {
    id: "CUST-4288",
    name: "Priya Nair",
    phone: "+91 98111 22233",
    joinedAt: "2024-06-30T08:00:00.000Z",
    status: CUSTOMER_STATUSES.active,
    flags: [CUSTOMER_FLAGS.repeatedRefunds, CUSTOMER_FLAGS.repeatedRefunds],
    stats: {
      totalBookings: 18,
      completedBookings: 15,
      cancelledBookings: 3,
      cancellationRate: 0.167,
      lifetimeValuePaise: 2_140_000,
      refundsPaise: 0,
      avgRatingGiven: 4.1,
    },
    addresses: [{ id: "addr_1", label: "Home", line: "18, Palm Grove", area: "Kondapur" }],
    recentBookings: [
      {
        id: "BK-8790",
        reference: "#B-8790",
        service: "Refrigerator",
        state: "Completed",
        slotAt: "2026-07-19T11:00:00.000Z",
        amountPaise: 149_900,
      },
      {
        id: "BK-8655",
        reference: "#B-8655",
        service: "AC Repair",
        state: "Completed",
        slotAt: "2026-06-28T09:30:00.000Z",
        amountPaise: 89_900,
      },
    ],
    version: 0,
    subscription: { hasSubscription: false, isCurrentlyActive: false },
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
