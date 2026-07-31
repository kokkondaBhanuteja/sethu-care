// Phone normalisation, in ONE place — mirrors apps/customer/src/features/auth/auth.phone.ts.
//
// Duplicated rather than promoted to a shared package: promoting a second consumer into a new
// @sethu/* package is a deliberate cross-app review (ENGINEERING-STANDARDS Part 3.2), not something
// to fold into a skeleton PR whose only sanctioned touch outside this app is packages/i18n. Flagged
// as a candidate for that review, not done silently.
//
// WHY THIS MATTERS MORE THAN IT LOOKS: `users.phone` is `TEXT NOT NULL UNIQUE` with no format CHECK
// (db/migrations/00003_identity.sql). So "9876543210" and "+919876543210" are two different rows —
// two accounts, two job histories, for one technician with one phone. Normalising at every call site
// instead of here is how that eventually happens.

/** India: 10 digits, first digit 6-9. Matches what a technician actually types. */
const TEN_DIGIT = /^[6-9]\d{9}$/;

export const PHONE_LENGTH = 10;
export const OTP_LENGTH = 6;

/** Strip everything a technician might paste or type around the number — spaces, dashes, +91, 0. */
export function digitsOnly(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  // Accept a pasted +91 or a leading 0 and reduce both to the bare ten digits, rather than rejecting
  // input that is perfectly identifiable.
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export function isValidPhone(raw: string): boolean {
  return TEN_DIGIT.test(digitsOnly(raw));
}

/**
 * The wire format: E.164 with the India country code, matching what the database already holds.
 * Call this exactly once per request, at the API boundary.
 */
export function toE164(raw: string): string {
  return `+91${digitsOnly(raw)}`;
}

/** For display back to the technician — the number they typed, in the shape they recognise. */
export function formatForDisplay(raw: string): string {
  const digits = digitsOnly(raw);
  return digits.length === PHONE_LENGTH ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}
