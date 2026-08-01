import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { CART_QUERY_KEYS } from "./cart.constants";
import { fetchOrder } from "./cart.api";
import { OrderPaymentBody } from "./OrderPaymentBody";

/** How often to re-check payment status while it is still PENDING — a fixed, short interval, not
 *  ../live's staleness-aware backoff curve: an order's payment either lands within a few polls or
 *  the customer leaves and comes back later, unlike a booking a customer watches for minutes. */
const POLL_MS = 4000;

/** Payment for a placed PRODUCT order — the appliance-store counterpart of
 *  ../payment/PaymentScreen.tsx. Reachable only via checkout's own navigation (CartScreen), behind
 *  RequireAuth like the cart itself. */
export function OrderPaymentScreen() {
  const { orderId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation("cart");
  const { t: tCommon } = useTranslation("common");

  const canOpenUpi = currentPlatform() !== "web";

  const order = useQuery({
    queryKey: CART_QUERY_KEYS.order(orderId),
    queryFn: () => fetchOrder(orderId),
    enabled: orderId.length > 0,
    refetchInterval: ({ state }) => (state.data?.payment?.isPaid ? false : POLL_MS),
    refetchIntervalInBackground: false,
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
      platform={currentPlatform()}
    >
      <QueryBoundary
        isLoading={order.isPending}
        isError={order.isError}
        error={order.error}
        skeleton={<OrderPaymentSkeleton />}
        onRetry={() => void order.refetch()}
      >
        {order.data?.payment ? (
          <OrderPaymentBody payment={order.data.payment} canOpenUpi={canOpenUpi} />
        ) : (
          // The order exists but opened no collection yet — should not happen in practice (checkout
          // always opens one), handled the same "not an error" way PaymentScreen treats an early
          // arrival rather than assuming it can never occur.
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-base font-semibold text-ink">{t("payment.statusPending")}</p>
            <p className="max-w-xs text-sm text-muted">{tCommon("empty.title")}</p>
          </div>
        )}
      </QueryBoundary>
    </MobileShell>
  );
}

function OrderPaymentSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4" aria-busy="true">
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-12 w-full rounded-md" />
    </div>
  );
}
