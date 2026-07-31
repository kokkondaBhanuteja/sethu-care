import type { BookingState } from "@sethu/domain";

// The shape the today SCREENS work in — post-mapper, every field required.
//
// It exists because huma runs with FieldsOptionalByDefault, so every field on the generated
// JobResponse is optional, including the booking id and the state. Screens must not each decide
// what to do about a job with no id or an unrecognised state: the mapper narrows once, at the
// boundary, and drops anything unusable.

export interface TodayJob {
  id: string;
  state: BookingState;
  serviceName: string;
  addressLine: string;
  customerName: string;
  /** Already formatted for display (e.g. "9:30 AM"), or "" when the server sent no schedule. */
  scheduledLabel: string;
  /** Derived from `state === "COMPLETED"` — what splitJobs groups on. */
  isCompleted: boolean;
}

/** The two groups the body renders: what is live, and what is already done today. */
export interface SplitJobs {
  active: TodayJob[];
  completed: TodayJob[];
}
