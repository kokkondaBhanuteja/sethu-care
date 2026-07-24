import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useSession } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";

import { showToast } from "../../lib/toast/toastStore";
import { fetchTicketDetail, reopenTicket, replyToTicket, resolveTicket } from "./tickets.api";
import { TICKET_QUERY_KEYS } from "./tickets.constants";
import type { ReplyInput, ResolveInput, TicketDetail } from "./tickets.types";

export interface UseTicketDetailResult {
  readonly query: UseQueryResult<TicketDetail>;
  readonly isSending: boolean;
  readonly isResolving: boolean;
  sendReply: (input: Omit<ReplyInput, "ticketId">) => Promise<void>;
  resolve: (reasonCode: ResolveInput["reasonCode"]) => Promise<void>;
  reopen: () => Promise<void>;
}

/**
 * The §6.26 conversation: the thread read plus reply / resolve / reopen. Every write invalidates the
 * detail so the new message, the resolved status and the reopened composer render from the refetch.
 * An internal note is the same reply with `internal: true` — the composer decides, not this hook.
 */
export function useTicketDetail(ticketId: string): UseTicketDetailResult {
  const { t } = useTranslation("adminTickets");
  const queryClient = useQueryClient();
  const author = useSession((state) => state.user)?.name ?? t("composer.defaultAuthor");

  const query = useQuery({
    queryKey: TICKET_QUERY_KEYS.detail(ticketId),
    queryFn: ({ signal }) => fetchTicketDetail(ticketId, signal),
  });

  // Invalidate the whole tickets scope, not just this detail: resolving / reopening moves the
  // ticket between segments and shifts the counts, and a reply changes the queue's last-message
  // preview — the list and the counts must not go stale behind the detail.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["tickets"] });

  const replyMutation = useMutation({
    mutationFn: (input: ReplyInput) => replyToTicket(input, author),
    onSuccess: () => invalidate(),
  });

  const resolveMutation = useMutation({
    mutationFn: (input: ResolveInput) => resolveTicket(input, t("resolve.systemEvent")),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("resolve.done"), tone: "success" });
    },
  });

  const reopenMutation = useMutation({
    mutationFn: () => reopenTicket(ticketId, t("reopen.systemEvent")),
    onSuccess: async () => {
      await invalidate();
      showToast({ message: t("reopen.done") });
    },
  });

  return {
    query,
    isSending: replyMutation.isPending,
    isResolving: resolveMutation.isPending || reopenMutation.isPending,
    sendReply: async (input) => {
      await replyMutation.mutateAsync({ ticketId, ...input });
    },
    resolve: async (reasonCode) => {
      await resolveMutation.mutateAsync({ ticketId, reasonCode });
    },
    reopen: async () => {
      // Fired straight from a button (not awaited by a form), so swallow the rejection here — the
      // failure toast is raised centrally by the mutation cache — rather than leak an unhandled one.
      try {
        await reopenMutation.mutateAsync();
      } catch {
        /* central mutation-cache toast */
      }
    },
  };
}
