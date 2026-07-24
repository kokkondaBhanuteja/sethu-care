import { mockRead, mockWrite } from "../../mocks/mockTransport";
import { CUSTOMER_PROFILES, toSummary } from "./customers.fixtures";
import { CUSTOMER_STATUSES } from "./customers.types";
import type {
  BlockCustomerInput,
  CustomerNote,
  CustomerProfile,
  CustomerSummary,
  GrantCreditInput,
} from "./customers.types";

// A mutable in-memory store seeded from the fixtures, so a note added / credit granted / block
// applied survives the invalidation refetch the mutation triggers — the mock behaves like the real
// endpoint will, not like a frozen snapshot. Reset only by a full reload.
const store: Record<string, CustomerProfile> = JSON.parse(JSON.stringify(CUSTOMER_PROFILES));

function noteId(): string {
  return `note_${Object.values(store).reduce((sum, profile) => sum + profile.notes.length, 0) + 1}`;
}

/** Search across name, email, phone (digits) and booking reference (§6.23). */
function matches(profile: CustomerProfile, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (query.length === 0) return false;
  const digits = query.replace(/\D/g, "");

  if (profile.name.toLowerCase().includes(query)) return true;
  if (profile.email.toLowerCase().includes(query)) return true;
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

export async function addCustomerNoteMock(
  customerId: string,
  author: string,
  text: string,
): Promise<CustomerNote> {
  return mockWrite(() => {
    const profile = store[customerId];
    if (!profile) throw new Error(`Unknown customer ${customerId}`);
    const note: CustomerNote = {
      id: noteId(),
      author,
      text,
      createdAt: "2026-07-20T10:12:00.000Z",
    };
    store[customerId] = { ...profile, notes: [note, ...profile.notes] };
    return note;
  });
}

export async function grantCreditMock(input: GrantCreditInput): Promise<CustomerProfile> {
  return mockWrite(() => {
    const profile = store[input.customerId];
    if (!profile) throw new Error(`Unknown customer ${input.customerId}`);
    const updated: CustomerProfile = {
      ...profile,
      walletBalancePaise: profile.walletBalancePaise + input.amountPaise,
    };
    store[input.customerId] = updated;
    return updated;
  });
}

export async function blockCustomerMock(input: BlockCustomerInput): Promise<CustomerProfile> {
  return mockWrite(() => {
    const profile = store[input.customerId];
    if (!profile) throw new Error(`Unknown customer ${input.customerId}`);
    const flags = profile.flags.includes("blocked")
      ? profile.flags
      : [...profile.flags, "blocked" as const];
    const updated: CustomerProfile = { ...profile, status: CUSTOMER_STATUSES.blocked, flags };
    store[input.customerId] = updated;
    return updated;
  });
}
