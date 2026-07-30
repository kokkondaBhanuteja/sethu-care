// Pins @sethu/domain's booking states to the generated contract, at compile time.
//
// WHY THIS FILE EXISTS. @sethu/domain is a pure leaf by rule and must not import @sethu/api-client,
// so it declares BOOKING_STATES itself, mirroring backend/internal/booking/state.go. That mirror is
// only safe if something notices when the two diverge — otherwise a backend state added, renamed or
// removed regenerates the client cleanly while the shared vocabulary silently keeps describing a
// lifecycle that no longer exists, and every screen switching on it is quietly wrong.
//
// It lives in the admin app because this is the only place that already depends on BOTH packages.
// It has no runtime job: the whole point is the type error.

import type { BookingState as GeneratedBookingState } from "@sethu/api-client";
import type { BookingState as DomainBookingState } from "@sethu/domain";

/**
 * `true` only when the two unions are mutually assignable. Divergence in either direction collapses
 * this to `never`, and the assignment below stops compiling.
 *
 * Both directions matter: the generated union gaining a state means @sethu/domain is missing one
 * (screens cannot describe it), and @sethu/domain having an extra means it describes something the
 * backend can never send (dead branches that read as handled).
 */
type MutuallyAssignable<Left, Right> = [Left] extends [Right]
  ? [Right] extends [Left]
    ? true
    : never
  : never;

/**
 * Exported so this is a used binding rather than something lint or tree-shaking can drop. Nothing
 * should read it — if it ever needs reading, the contract is being checked at runtime, which is the
 * wrong time.
 */
export const BOOKING_STATES_MATCH_CONTRACT: MutuallyAssignable<
  DomainBookingState,
  GeneratedBookingState
> = true;
