import { useState } from "react";
import { Card, CardContent } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { MessageThread } from "./MessageThread";
import { ReplyComposer } from "./ReplyComposer";
import { ResolveTicketDialog } from "./ResolveTicketDialog";
import { TicketDetailSkeleton } from "./TicketSkeletons";
import { TicketHeader } from "./TicketHeader";
import { TicketLinksCard } from "./TicketLinksCard";
import { TICKET_SEGMENTS } from "./tickets.types";
import { useTicketDetail } from "./useTicketDetail";

/**
 * The §6.26 body both shells render over one `useTicketDetail` hook: header, context links, the
 * conversation, then the composer — which collapses to a Reopen when the ticket is resolved. The
 * resolve dialog is owned here.
 */
export function TicketDetailContent({ ticketId }: { ticketId: string }) {
  const detail = useTicketDetail(ticketId);
  const [resolveOpen, setResolveOpen] = useState(false);

  return (
    <>
      <QueryBoundary query={detail.query} skeleton={<TicketDetailSkeleton />}>
        {(ticket) => (
          <div className="flex flex-col gap-6">
            <TicketHeader ticket={ticket} />
            <TicketLinksCard ticket={ticket} />
            <Card>
              <CardContent>
                <MessageThread messages={ticket.messages} />
              </CardContent>
            </Card>
            <ReplyComposer
              resolved={ticket.status === TICKET_SEGMENTS.resolved}
              isSending={detail.isSending}
              onSend={(text, internal) => detail.sendReply({ text, internal })}
              onResolve={() => setResolveOpen(true)}
              onReopen={detail.reopen}
            />
          </div>
        )}
      </QueryBoundary>

      <ResolveTicketDialog
        isOpen={resolveOpen}
        isPending={detail.isResolving}
        onDismiss={() => setResolveOpen(false)}
        onConfirm={async (reason) => {
          await detail.resolve(reason);
          setResolveOpen(false);
        }}
      />
    </>
  );
}
