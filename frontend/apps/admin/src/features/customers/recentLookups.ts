import { RECENT_LOOKUPS_KEY, RECENT_LOOKUPS_MAX } from "./customers.constants";
import type { CustomerSummary } from "./customers.types";

/** A remembered lookup — id + name + masked phone only, never the full number (§6.23 privacy). */
export interface RecentLookup {
  readonly id: string;
  readonly name: string;
  readonly maskedPhone: string;
}

function isRecentLookup(value: unknown): value is RecentLookup {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  // Check the field TYPES, not just their presence — a corrupt/legacy payload must be dropped, not
  // cast through and rendered as "[object Object]".
  return (
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.maskedPhone === "string"
  );
}

/** Recent lookups persist locally for quick re-access (§6.23). Storage failures degrade to empty. */
export function readRecentLookups(): readonly RecentLookup[] {
  try {
    const raw = window.localStorage.getItem(RECENT_LOOKUPS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isRecentLookup) : [];
  } catch {
    return [];
  }
}

/** Records a lookup at the front, de-duplicated by id, capped — and returns the new list. */
export function pushRecentLookup(customer: CustomerSummary): readonly RecentLookup[] {
  const entry: RecentLookup = {
    id: customer.id,
    name: customer.name,
    maskedPhone: customer.maskedPhone,
  };
  const next = [entry, ...readRecentLookups().filter((recent) => recent.id !== entry.id)].slice(
    0,
    RECENT_LOOKUPS_MAX,
  );
  try {
    window.localStorage.setItem(RECENT_LOOKUPS_KEY, JSON.stringify(next));
  } catch {
    // Private-mode / quota: the list stays in memory for this session, which is enough.
  }
  return next;
}
