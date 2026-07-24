import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { StepUpChallenge } from "../../components/ui/StepUpChallenge";
import { AddNoteDialog } from "./AddNoteDialog";
import { AddressesCard, PaymentsCard, TicketsCard, WalletCard } from "./CustomerAsideCards";
import { BlockCustomerDialog } from "./BlockCustomerDialog";
import { CustomerActionBar } from "./CustomerActionBar";
import { CustomerBookingsCard } from "./CustomerBookingsCard";
import { CustomerHeader } from "./CustomerHeader";
import { CustomerNotesCard } from "./CustomerNotesCard";
import { CustomerProfileSkeleton } from "./CustomerSkeletons";
import { CustomerStatsCard } from "./CustomerStatsCard";
import { GrantCreditDialog } from "./GrantCreditDialog";
import { useCustomerProfile } from "./useCustomerProfile";

type OpenDialog = "none" | "note" | "credit" | "block";

/**
 * The §6.24 profile body both shells render: header + actions, then a two-thirds record column
 * (stats, bookings, notes) beside an aside (wallet, addresses, payments, tickets). It owns the
 * dialog state and mounts the two step-up challenges; the credit and block writes are gated on a
 * fresh challenge inside `useCustomerProfile`.
 */
export function CustomerProfileContent({ customerId }: { customerId: string }) {
  const { t } = useTranslation("adminCustomers");
  const { t: tShell } = useTranslation("adminShell");
  const profile = useCustomerProfile(customerId);
  const [dialog, setDialog] = useState<OpenDialog>("none");
  const close = () => setDialog("none");

  return (
    <>
      <QueryBoundary query={profile.query} skeleton={<CustomerProfileSkeleton />}>
        {(data) => (
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <CustomerHeader profile={data} />
              <CustomerActionBar
                profile={data}
                onAddNote={() => setDialog("note")}
                onGrantCredit={() => setDialog("credit")}
                onBlock={() => setDialog("block")}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="flex flex-col gap-4 lg:col-span-2">
                <CustomerStatsCard stats={data.stats} />
                <CustomerBookingsCard bookings={data.recentBookings} />
                <CustomerNotesCard notes={data.notes} onAddNote={() => setDialog("note")} />
              </div>
              <div className="flex flex-col gap-4">
                <WalletCard balancePaise={data.walletBalancePaise} />
                <AddressesCard addresses={data.addresses} />
                <PaymentsCard methods={data.paymentMethods} />
                <TicketsCard tickets={data.tickets} />
              </div>
            </div>
          </div>
        )}
      </QueryBoundary>

      <AddNoteDialog
        isOpen={dialog === "note"}
        isPending={profile.isMutating}
        onDismiss={close}
        onSubmit={profile.addNote}
      />
      <GrantCreditDialog
        customerId={customerId}
        isOpen={dialog === "credit"}
        isPending={profile.isMutating}
        onDismiss={close}
        onSubmit={profile.submitCredit}
      />
      <BlockCustomerDialog
        customerId={customerId}
        isOpen={dialog === "block"}
        isPending={profile.isMutating}
        onDismiss={close}
        onSubmit={profile.submitBlock}
      />

      <StepUpChallenge
        stepUp={profile.creditStepUp}
        title={t("credit.stepUpTitle")}
        confirmLabel={tShell("actions.confirm")}
      />
      <StepUpChallenge
        stepUp={profile.blockStepUp}
        tone="danger"
        title={t("block.stepUpTitle")}
        confirmLabel={tShell("actions.confirm")}
      />
    </>
  );
}
