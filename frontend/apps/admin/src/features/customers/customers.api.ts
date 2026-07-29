import { opsBlockCustomer, opsGetCustomer, opsListCustomers } from "@sethu/api-client";

import { env } from "../../lib/env";
import { normalizeError } from "../../lib/http/apiError";
import { mapCustomerProfile, mapCustomerSummary } from "./customers.api.map";
import { blockCustomerMock, fetchCustomerProfileMock, searchCustomersMock } from "./customers.mock";
import type { BlockCustomerInput, CustomerProfile, CustomerSummary } from "./customers.types";

// The one boundary between the Customers screens and their data.
//
// `/ops/customers`, `/ops/customers/{id}` and `/ops/customers/{id}/block` are REAL (backend
// internal/customerops): with mocks off every read is sdk call → pure mapper → feature types, and
// the block sends an `Idempotency-Key` plus the standing CAS `version` the operator read. The mock
// branch is untouched, so unit tests and the designed-state walks behave exactly as before.
//
// Add-note and grant-credit used to live here. Both are GONE rather than mocked: the contract has
// exactly one customer mutation, and nothing stores a note or a goodwill balance — a call that
// resolved against an in-memory store would report to an operator that something happened which
// did not.

/** Everything thrown at this boundary leaves as an ApiError. */
async function call<TResult>(run: () => Promise<TResult>, failure: string): Promise<TResult> {
  try {
    return await run();
  } catch (thrown) {
    throw normalizeError(thrown, failure);
  }
}

export async function searchCustomers(
  query: string,
  signal?: AbortSignal,
): Promise<readonly CustomerSummary[]> {
  return call(async () => {
    if (env.useMocks) return await searchCustomersMock(query, signal);

    const result = await opsListCustomers({ query: { q: query }, signal });
    if (result.data === undefined) throw result.response;
    return result.data.items.map(mapCustomerSummary);
  }, "The customer search could not be completed.");
}

export async function fetchCustomerProfile(
  customerId: string,
  signal?: AbortSignal,
): Promise<CustomerProfile> {
  return call(async () => {
    if (env.useMocks) return await fetchCustomerProfileMock(customerId, signal);

    const result = await opsGetCustomer({ path: { id: customerId }, signal });
    if (result.data === undefined) throw result.response;
    return mapCustomerProfile(result.data);
  }, "This customer could not be loaded.");
}

export async function blockCustomer(input: BlockCustomerInput): Promise<CustomerProfile> {
  return call(async () => {
    if (env.useMocks) return await blockCustomerMock(input);

    const result = await opsBlockCustomer({
      path: { id: input.customerId },
      // One key per submit attempt: without it a retried block is a second audited decision.
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: {
        reasonCode: input.reasonCode as never,
        note: input.note,
        // The version the operator READ. A stale one is a 409 the console renders as
        // "someone else just changed this", never a silent overwrite.
        version: input.version,
      },
    });
    if (result.data === undefined) throw result.response;

    // The block answers with the new standing and version, not the whole record, so the profile is
    // re-read to keep one shape flowing upward — the caller invalidates and this is the refetch.
    return await fetchCustomerProfile(input.customerId);
  }, "The customer could not be blocked.");
}
