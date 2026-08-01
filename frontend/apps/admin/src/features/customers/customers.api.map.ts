// Pure mappers from the generated `/ops/customers*` payloads (@sethu/api-client) onto this
// feature's normative shapes — every field copied explicitly so a contract drift is a compile error
// here rather than an undefined on a screen.
//
// The flag and status vocabularies are shared literal-for-literal with the server, so the
// assignments below prove them equal; an unrecognised flag is dropped rather than widened, because
// rendering a code this console has no wording for would put a raw enum in front of an operator.

import type {
  CustomerDetail as ApiCustomerDetail,
  CustomerListItem as ApiCustomerListItem,
  OpsCustomerSubscription as ApiCustomerSubscription,
  SubscriptionPlanItem as ApiSubscriptionPlan,
} from "@sethu/api-client";

import {
  CUSTOMER_FLAGS,
  CUSTOMER_STATUSES,
  type CustomerBooking,
  type CustomerFlag,
  type CustomerProfile,
  type CustomerStatus,
  type CustomerSubscription,
  type CustomerSummary,
  type SavedAddress,
  type SubscriptionPlan,
} from "./customers.types";

const KNOWN_FLAGS: readonly string[] = Object.values(CUSTOMER_FLAGS);

function mapFlags(values: readonly string[]): readonly CustomerFlag[] {
  return values.filter((value): value is CustomerFlag => KNOWN_FLAGS.includes(value));
}

function mapStatus(value: string): CustomerStatus {
  return value === CUSTOMER_STATUSES.blocked ? CUSTOMER_STATUSES.blocked : CUSTOMER_STATUSES.active;
}

export function mapCustomerSummary(payload: ApiCustomerListItem): CustomerSummary {
  return {
    id: payload.id,
    name: payload.name,
    // Already masked by the server — this console never sees the full number in a list, so there is
    // nothing here to mask and nothing to accidentally reveal.
    maskedPhone: payload.phone,
    totalBookings: payload.bookings,
    lifetimeValuePaise: payload.lifetimeValuePaise,
    joinedAt: payload.joinedAt,
    status: mapStatus(payload.status),
    flags: mapFlags(payload.flags),
  };
}

function mapAddress(payload: ApiCustomerDetail["addresses"][number]): SavedAddress {
  return { id: payload.id, label: payload.label, line: payload.line, area: payload.area };
}

function mapBooking(payload: ApiCustomerDetail["recentBookings"][number]): CustomerBooking {
  return {
    id: payload.id,
    reference: payload.reference,
    service: payload.serviceName,
    state: payload.state,
    slotAt: payload.slotAt,
    amountPaise: payload.amountPaise,
  };
}

export function mapCustomerProfile(payload: ApiCustomerDetail): CustomerProfile {
  return {
    id: payload.id,
    name: payload.name,
    phone: payload.phone,
    joinedAt: payload.joinedAt,
    status: mapStatus(payload.status),
    blockedReasonCode: payload.blockedReasonCode,
    flags: mapFlags(payload.flags),
    stats: {
      totalBookings: payload.stats.totalBookings,
      completedBookings: payload.stats.completedBookings,
      cancelledBookings: payload.stats.cancelledBookings,
      cancellationRate: payload.stats.cancellationRate,
      lifetimeValuePaise: payload.stats.lifetimeValuePaise,
      refundsPaise: payload.stats.refundsPaise,
      avgRatingGiven: payload.stats.avgRatingGiven,
    },
    addresses: payload.addresses.map(mapAddress),
    recentBookings: payload.recentBookings.map(mapBooking),
    version: payload.version,
    subscription: mapSubscription(payload.subscription),
  };
}

/** The quiet subscription's card — every field copied explicitly, exactly like the rest of this
 *  file, so the server adding or renaming a field is a compile error here rather than an
 *  undefined rendered on a screen. */
export function mapSubscription(payload: ApiCustomerSubscription): CustomerSubscription {
  return {
    hasSubscription: payload.hasSubscription,
    isCurrentlyActive: payload.isCurrentlyActive,
    planId: payload.planId,
    planName: payload.planName,
    discountBps: payload.discountBps,
    startsAt: payload.startsAt,
    endsAt: payload.endsAt,
    note: payload.note,
    version: payload.version,
  };
}

/** One row of the plan catalogue the grant dialog picks from (GET /ops/subscription-plans). */
export function mapSubscriptionPlan(payload: ApiSubscriptionPlan): SubscriptionPlan {
  return {
    id: payload.id,
    name: payload.name,
    discountBps: payload.discountBps,
    durationDays: payload.durationDays,
  };
}
