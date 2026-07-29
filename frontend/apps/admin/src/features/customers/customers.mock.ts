import { mockRead, mockWrite } from "../../mocks/mockTransport";
import { CUSTOMER_PROFILES, toSummary } from "./customers.fixtures";
import { CUSTOMER_STATUSES } from "./customers.types";
import type { BlockCustomerInput, CustomerProfile, CustomerSummary } from "./customers.types";

// A mutable in-memory store seeded from the fixtures, so a block applied survives the invalidation
// refetch the mutation triggers — the mock behaves like the real endpoint does, not like a frozen
// snapshot. Reset only by a full reload.
//
// It mirrors `/ops/customers*` and nothing more: there is no note or credit write here, because
// there is none on the server either, and a mock that offered one would let the two branches drift.

const store: Record<string, CustomerProfile> = JSON.parse(JSON.stringify(CUSTOMER_PROFILES));

/**
 * Search across name, phone digits and booking reference. The server matches name and phone; the
 * reference match is a mock-only convenience for reaching a fixture quickly in dev, and it costs
 * nothing because the real branch never runs this function.
 */
function matches(profile: CustomerProfile, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (query.length === 0) return false;
  const digits = query.replace(/\D/g, "");

  if (profile.name.toLowerCase().includes(query)) return true;
  if (digits.length >= 4 && profile.phone.replace(/\D/g, "").includes(digits)) return true;
  return profile.recentBookings.some(
    (booking) =>
      booking.reference.toLowerCase().includes(query) || booking.id.toLowerCase().includes(query),
  );
}

export async function searchCustomersMock(
  query: string,
  signal?: AbortSignal,
): Promise<readonly CustomerSummary[]> {
  return mockRead(
    () =>
      Object.values(store)
        .filter((profile) => matches(profile, query))
        .map(toSummary),
    { ...(signal ? { signal } : {}), emptyValue: [] },
  );
}

export async function fetchCustomerProfileMock(
  customerId: string,
  signal?: AbortSignal,
): Promise<CustomerProfile> {
  return mockRead(
    () => {
      const profile = store[customerId];
      if (!profile) throw new Error(`Unknown customer ${customerId}`);
      return profile;
    },
    { ...(signal ? { signal } : {}) },
  );
}

export async function blockCustomerMock(input: BlockCustomerInput): Promise<CustomerProfile> {
  return mockWrite(() => {
    const profile = store[input.customerId];
    if (!profile) throw new Error(`Unknown customer ${input.customerId}`);
    const flags = profile.flags.includes("blocked")
      ? profile.flags
      : [...profile.flags, "blocked" as const];
    // The version advances exactly as the server's CAS does, so a second block against a stale
    // version behaves the same way in dev as it will in production.
    const updated: CustomerProfile = {
      ...profile,
      status: CUSTOMER_STATUSES.blocked,
      blockedReasonCode: input.reasonCode,
      flags,
      version: profile.version + 1,
    };
    store[input.customerId] = updated;
    return updated;
  });
}
