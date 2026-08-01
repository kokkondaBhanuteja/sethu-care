import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useTranslation } from "@sethu/i18n";

import { useStepUp, type StepUpState } from "../../hooks/useStepUp";
import { ADMIN_ACTIONS } from "../../lib/permissions/actions";
import { showToast } from "../../lib/toast/toastStore";
import {
  blockCustomer,
  fetchCustomerProfile,
  fetchSubscriptionPlans,
  grantSubscription,
  revokeSubscription,
} from "./customers.api";
import { CUSTOMER_QUERY_KEYS } from "./customers.constants";
import type {
  BlockCustomerInput,
  CustomerProfile,
  GrantSubscriptionInput,
  RevokeSubscriptionInput,
  SubscriptionPlan,
} from "./customers.types";

export interface UseCustomerProfileResult {
  readonly query: UseQueryResult<CustomerProfile>;
  readonly blockStepUp: StepUpState;
  readonly revokeStepUp: StepUpState;
  readonly isMutating: boolean;
  readonly subscriptionPlans: UseQueryResult<readonly SubscriptionPlan[]>;
  /** Block the customer — steps up first; new bookings stop, active ones are untouched (§6.24).
   *  Resolves false if the operator cancels the challenge, so the caller keeps its form open. */
  submitBlock: (input: Omit<BlockCustomerInput, "version">) => Promise<boolean>;
  /** Grant the customer a plan (the quiet subscription) — additive, no step-up: its compensating
   *  action is Revoke, not a timed undo. */
  submitGrant: (input: Omit<GrantSubscriptionInput, "customerId">) => Promise<boolean>;
  /** Revoke the customer's active plan — steps up first, since this ends a negotiated commercial
   *  deal; resolves false if the operator cancels the challenge. */
  submitRevoke: (
    input: Omit<RevokeSubscriptionInput, "customerId" | "version">,
  ) => Promise<boolean>;
}

/**
 * The profile read plus its one mutation. Block reads its step-up requirement from the action
 * registry (`useStepUp`) — the policy is never restated here — and gates the write on a fresh
 * challenge. The write invalidates the profile so the blocked status and its flag render from the
 * refetch, not an optimistic guess.
 *
 * The `version` the block sends is taken from the LOADED profile rather than from the caller: it is
 * the record as this operator actually read it, which is exactly what the server's CAS is asking
 * about. A dialog cannot supply it, and should not have to know it exists.
 */
export function useCustomerProfile(customerId: string): UseCustomerProfileResult {
  const { t } = useTranslation("adminCustomers");
  const queryClient = useQueryClient();
  const blockStepUp = useStepUp(ADMIN_ACTIONS.blockCustomer);
  const revokeStepUp = useStepUp(ADMIN_ACTIONS.revokeSubscription);

  const query = useQuery({
    queryKey: CUSTOMER_QUERY_KEYS.profile(customerId),
    queryFn: ({ signal }) => fetchCustomerProfile(customerId, signal),
  });

  // The plan catalogue ops picks from — fetched once, shared by every profile, not scoped to
  // this customer.
  const subscriptionPlans = useQuery({
    queryKey: CUSTOMER_QUERY_KEYS.subscriptionPlans(),
    queryFn: ({ signal }) => fetchSubscriptionPlans(signal),
  });

  // Invalidate the whole customers scope, not just this profile: blocking flips the status and adds
  // a flag that the lookup row also shows, so a cached search must not keep rendering the old state.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["customers"] });

  const blockMutation = useMutation({
    mutationFn: (input: BlockCustomerInput) => blockCustomer(input),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("block.done"), tone: "success" });
    },
  });

  const grantMutation = useMutation({
    mutationFn: (input: GrantSubscriptionInput) => grantSubscription(input),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("subscription.grantDone"), tone: "success" });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (input: RevokeSubscriptionInput) => revokeSubscription(input),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("subscription.revokeDone"), tone: "success" });
    },
  });

  const submitBlock = async (input: Omit<BlockCustomerInput, "version">): Promise<boolean> => {
    if (!(await blockStepUp.request())) return false;
    await blockMutation.mutateAsync({ ...input, version: query.data?.version ?? 0 });
    return true;
  };

  const submitGrant = async (
    input: Omit<GrantSubscriptionInput, "customerId">,
  ): Promise<boolean> => {
    await grantMutation.mutateAsync({ ...input, customerId });
    return true;
  };

  // The version travels with the LOADED profile's subscription card, not through the dialog — the
  // record as this operator actually read it, exactly what the server's CAS is asking about (same
  // rule submitBlock already follows for the customer's own version).
  const submitRevoke = async (
    input: Omit<RevokeSubscriptionInput, "customerId" | "version">,
  ): Promise<boolean> => {
    if (!(await revokeStepUp.request())) return false;
    await revokeMutation.mutateAsync({
      ...input,
      customerId,
      version: query.data?.subscription.version ?? 0,
    });
    return true;
  };

  return {
    query,
    blockStepUp,
    revokeStepUp,
    subscriptionPlans,
    // `isChallenging` is included so a dialog's submit disables while the step-up modal is up —
    // a second submit would overwrite the pending `useStepUp` resolver and hang the first request.
    isMutating:
      blockMutation.isPending ||
      blockStepUp.isChallenging ||
      grantMutation.isPending ||
      revokeMutation.isPending ||
      revokeStepUp.isChallenging,
    submitBlock,
    submitGrant,
    submitRevoke,
  };
}
