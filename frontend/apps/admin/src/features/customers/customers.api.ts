import {
  addCustomerNoteMock,
  blockCustomerMock,
  fetchCustomerProfileMock,
  grantCreditMock,
  searchCustomersMock,
} from "./customers.mock";
import type {
  BlockCustomerInput,
  CustomerNote,
  CustomerProfile,
  CustomerSummary,
  GrantCreditInput,
} from "./customers.types";

// The one boundary between the Customers screens and their data.
//
// `/ops/customers*` (search, profile, block) is on the backend's list (docs/admin-api-contract.md,
// "MISSING — v1.1"), so every call reads/writes the mock today. When the endpoints land, add the
// `env.useMocks` guard + generated-client calls + pure mappers here; nothing above this file moves.

export async function searchCustomers(
  query: string,
  signal?: AbortSignal,
): Promise<readonly CustomerSummary[]> {
  return searchCustomersMock(query, signal);
}

export async function fetchCustomerProfile(
  customerId: string,
  signal?: AbortSignal,
): Promise<CustomerProfile> {
  return fetchCustomerProfileMock(customerId, signal);
}

export async function addCustomerNote(
  customerId: string,
  author: string,
  text: string,
): Promise<CustomerNote> {
  return addCustomerNoteMock(customerId, author, text);
}

export async function grantCredit(input: GrantCreditInput): Promise<CustomerProfile> {
  return grantCreditMock(input);
}

export async function blockCustomer(input: BlockCustomerInput): Promise<CustomerProfile> {
  return blockCustomerMock(input);
}
