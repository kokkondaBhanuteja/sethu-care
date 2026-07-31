import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { getPayment } from "@sethu/api-client";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { PaymentBody, type PaymentDetails } from "./PaymentBody";

/** Payment for a completed booking. */
export function PaymentScreen() {
  const { bookingId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation("booking");
  const { t: tCommon } = useTranslation("common");

  // A upi:// intent can only resolve where there is an app to resolve it. On web it does nothing, so the
  // button is not offered there — see PaymentBody.
  const canOpenUpi = currentPlatform() !== "web";

  const payment = useQuery({
    queryKey: ["payment", bookingId] as const,
    queryFn: async (): Promise<PaymentDetails | null> => {
      const response = await getPayment({ path: { id: bookingId }, throwOnError: true });
      const body = response.data;
      if (!body?.reference) return null;
      return {
        // Verbatim from the server — the one money field that is a formatted string, not paise.
        amount: body.amount ?? "",
        reference: body.reference,
        isPaid: body.status === "PAID" || body.status === "CAPTURED",
        upiLink: body.upi_link ?? "",
      };
    },
    enabled: bookingId.length > 0,
  });

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("payment.title")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
    >
      <QueryBoundary
        isLoading={payment.isPending}
        isError={payment.isError}
        error={payment.error}
        skeleton={<PaymentSkeleton />}
        onRetry={() => void payment.refetch()}
      >
        {payment.data ? (
          <PaymentBody payment={payment.data} canOpenUpi={canOpenUpi} />
        ) : (
          // No collection exists yet. Not an error: a payment record only appears after completion, so a
          // customer arriving early is early, not broken.
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-base font-semibold text-ink">{t("payment.statusPending")}</p>
            <p className="max-w-xs text-sm text-muted">{tCommon("empty.title")}</p>
          </div>
        )}
      </QueryBoundary>
    </MobileShell>
  );
}

function PaymentSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4" aria-busy="true">
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-12 w-full rounded-md" />
    </div>
  );
}
