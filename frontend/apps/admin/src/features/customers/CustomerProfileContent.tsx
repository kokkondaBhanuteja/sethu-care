import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { StepUpChallenge } from "../../components/ui/StepUpChallenge";
import { AddressesCard } from "./CustomerAsideCards";
import { BlockCustomerDialog } from "./BlockCustomerDialog";
import { CustomerActionBar } from "./CustomerActionBar";
import { CustomerBookingsCard } from "./CustomerBookingsCard";
import { CustomerHeader } from "./CustomerHeader";
import { CustomerProfileSkeleton } from "./CustomerSkeletons";
import { CustomerStatsCard } from "./CustomerStatsCard";
import { useCustomerProfile } from "./useCustomerProfile";

type OpenDialog = "none" | "block";

/**
 * The §6.24 profile body both shells render: header + actions, then a two-thirds record column
 * (stats, bookings) beside an aside (addresses). It owns the dialog state and mounts the block
 * step-up challenge; the block write is gated on a fresh challenge inside `useCustomerProfile`.
 *
 * The wallet, notes, payments and tickets sections the artifact draws are NOT rendered: none of
 * them has a store or an endpoint behind it (`/ops/customers*` serves identity, standing,
 * aggregates, addresses and bookings — see the feature CLAUDE.md). Drawing them against invented
 * data was the state this screen shipped in; showing an operator a wallet balance or a "note
 * saved" that the system does not hold is worse than the section being absent.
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
              <CustomerActionBar profile={data} onBlock={() => setDialog("block")} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="flex flex-col gap-4 lg:col-span-2">
                <CustomerStatsCard stats={data.stats} />
                <CustomerBookingsCard bookings={data.recentBookings} />
              </div>
              <div className="flex flex-col gap-4">
                <AddressesCard addresses={data.addresses} />
              </div>
            </div>
          </div>
        )}
      </QueryBoundary>

      <BlockCustomerDialog
        customerId={customerId}
        isOpen={dialog === "block"}
        isPending={profile.isMutating}
        onDismiss={close}
        onSubmit={profile.submitBlock}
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
