import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useSession } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";

import { useStepUp, type StepUpState } from "../../hooks/useStepUp";
import { ADMIN_ACTIONS } from "../../lib/permissions/actions";
import { showToast } from "../../lib/toast/toastStore";
import {
  addCustomerNote,
  blockCustomer,
  fetchCustomerProfile,
  grantCredit,
} from "./customers.api";
import { CUSTOMER_QUERY_KEYS } from "./customers.constants";
import type { BlockCustomerInput, CustomerProfile, GrantCreditInput } from "./customers.types";

export interface UseCustomerProfileResult {
  readonly query: UseQueryResult<CustomerProfile>;
  readonly creditStepUp: StepUpState;
  readonly blockStepUp: StepUpState;
  readonly isMutating: boolean;
  addNote: (text: string) => Promise<void>;
  /** Grant a goodwill credit — steps up first (§6.24, action registry: high risk). Resolves false
   *  if the operator cancels the challenge, so the caller can keep its form open. */
  submitCredit: (input: GrantCreditInput) => Promise<boolean>;
  /** Block the customer — steps up first; new bookings stop, active ones are untouched (§6.24). */
  submitBlock: (input: BlockCustomerInput) => Promise<boolean>;
}

/**
 * The profile read plus its three mutations. Credit and Block read their step-up requirement from
 * the action registry (`useStepUp`) — the policy is never restated here — and gate the write on a
 * fresh challenge. Every write invalidates the profile so the wallet, the note thread and the
 * blocked status render from the refetch, not an optimistic guess.
 */
export function useCustomerProfile(customerId: string): UseCustomerProfileResult {
  const { t } = useTranslation("adminCustomers");
  const queryClient = useQueryClient();
  const author = useSession((state) => state.user)?.name ?? t("notes.defaultAuthor");
  const creditStepUp = useStepUp(ADMIN_ACTIONS.goodwillCredit);
  const blockStepUp = useStepUp(ADMIN_ACTIONS.blockCustomer);

  const query = useQuery({
    queryKey: CUSTOMER_QUERY_KEYS.profile(customerId),
    queryFn: ({ signal }) => fetchCustomerProfile(customerId, signal),
  });

  // Invalidate the whole customers scope, not just this profile: blocking flips the status and adds
  // a flag that the lookup row also shows, so a cached search must not keep rendering the old state.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["customers"] });

  const noteMutation = useMutation({
    mutationFn: (text: string) => addCustomerNote(customerId, author, text),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("notes.added") });
    },
  });

  const creditMutation = useMutation({
    mutationFn: (input: GrantCreditInput) => grantCredit(input),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("credit.granted"), tone: "success" });
    },
  });

  const blockMutation = useMutation({
    mutationFn: (input: BlockCustomerInput) => blockCustomer(input),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("block.done"), tone: "success" });
    },
  });

  const submitCredit = async (input: GrantCreditInput): Promise<boolean> => {
    if (!(await creditStepUp.request())) return false;
    await creditMutation.mutateAsync(input);
    return true;
  };

  const submitBlock = async (input: BlockCustomerInput): Promise<boolean> => {
    if (!(await blockStepUp.request())) return false;
    await blockMutation.mutateAsync(input);
    return true;
  };

  return {
    query,
    creditStepUp,
    blockStepUp,
    // `isChallenging` is included so the dialog's submit disables while the step-up modal is up —
    // a second submit would overwrite the pending `useStepUp` resolver and hang the first request.
    isMutating:
      noteMutation.isPending ||
      creditMutation.isPending ||
      blockMutation.isPending ||
      creditStepUp.isChallenging ||
      blockStepUp.isChallenging,
    addNote: async (text: string) => {
      await noteMutation.mutateAsync(text);
    },
    submitCredit,
    submitBlock,
  };
}
