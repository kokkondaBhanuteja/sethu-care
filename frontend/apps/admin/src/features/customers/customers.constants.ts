import { CUSTOMER_FLAGS, type CustomerFlag } from "./customers.types";

export const CUSTOMER_QUERY_KEYS = {
  search: (query: string) => ["customers", "search", query] as const,
  profile: (customerId: string) => ["customers", "profile", customerId] as const,
  /** The plan catalogue (GET /ops/subscription-plans) — not scoped to one customer, since ops
   *  picks from the same small set for everyone. */
  subscriptionPlans: () => ["customers", "subscription-plans"] as const,
};

/** Recent lookups persist locally for quick re-access (§6.23). */
export const RECENT_LOOKUPS_KEY = "sethu.admin.customerRecentLookups";
export const RECENT_LOOKUPS_MAX = 6;

/** A search needs at least this much to run — a single character matches everyone, uselessly. */
export const MIN_QUERY_LENGTH = 2;

/** Goodwill credit cap (§6.27): ₹500 default, above which desktop Super-Admin approval is needed. */
export const GOODWILL_CAP_PAISE = 50_000;

/** The loud flags the LIST surfaces, in priority order — the profile shows every flag it holds. */
export const LIST_FLAG_ORDER: readonly CustomerFlag[] = [
  CUSTOMER_FLAGS.blocked,
  CUSTOMER_FLAGS.vip,
  CUSTOMER_FLAGS.highCancellation,
];

type PillTone = "danger" | "warning" | "success" | "neutral" | "brand" | "info";

/** flag → StatusPill tone + label key. Colour never carries meaning alone (§4.8): every pill has
 *  its word. */
export const FLAG_PRESENTATION: Record<
  CustomerFlag,
  { readonly tone: PillTone; readonly labelKey: string }
> = {
  [CUSTOMER_FLAGS.blocked]: { tone: "danger", labelKey: "flags.blocked" },
  [CUSTOMER_FLAGS.vip]: { tone: "brand", labelKey: "flags.vip" },
  [CUSTOMER_FLAGS.highCancellation]: { tone: "warning", labelKey: "flags.highCancellation" },
  [CUSTOMER_FLAGS.repeatedRefunds]: { tone: "warning", labelKey: "flags.repeatedRefunds" },
};

/** Reason vocabulary for a goodwill credit (§6.24 action). */
export const CREDIT_REASONS = {
  goodwill: "goodwill",
  serviceIssue: "service_issue",
  compensation: "compensation",
  other: "other",
} as const;

export type CreditReason = (typeof CREDIT_REASONS)[keyof typeof CREDIT_REASONS];

export const CREDIT_REASON_LABEL_KEYS: Record<CreditReason, string> = {
  [CREDIT_REASONS.goodwill]: "credit.reasonGoodwill",
  [CREDIT_REASONS.serviceIssue]: "credit.reasonServiceIssue",
  [CREDIT_REASONS.compensation]: "credit.reasonCompensation",
  [CREDIT_REASONS.other]: "credit.reasonOther",
};

/** Reason vocabulary for blocking a customer (§6.24 action). */
export const BLOCK_REASONS = {
  fraud: "fraud",
  abuse: "abuse",
  chargebacks: "repeated_chargebacks",
  safety: "safety_concern",
  other: "other",
} as const;

export type BlockReason = (typeof BLOCK_REASONS)[keyof typeof BLOCK_REASONS];

export const BLOCK_REASON_LABEL_KEYS: Record<BlockReason, string> = {
  [BLOCK_REASONS.fraud]: "block.reasonFraud",
  [BLOCK_REASONS.abuse]: "block.reasonAbuse",
  [BLOCK_REASONS.chargebacks]: "block.reasonChargebacks",
  [BLOCK_REASONS.safety]: "block.reasonSafety",
  [BLOCK_REASONS.other]: "block.reasonOther",
};

/** Mirrors the server's floor (internal/subscription's revokeNoteMinLength) so the console
 *  refuses locally with the same rule the API would otherwise 422 on — one round trip saved,
 *  never a different rule. */
export const SUBSCRIPTION_REVOKE_NOTE_MIN_LENGTH = 10;
