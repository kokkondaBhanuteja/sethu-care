import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { isTerminalOrderStatus } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { CART_QUERY_KEYS, ORDER_PAYMENT_POLL_MS } from "./cart.constants";
import { fetchOrder } from "./cart.api";
import { OrderPaymentBody } from "./OrderPaymentBody";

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
    // Stops on the ORDER's own status, not only OrderPayment.isPaid — a REFUNDED/CANCELLED order
    // (C4) has no payment left to land, and `!state.data` (no data yet, OR a response the mapper
    // could not read at all) also stops rather than polling forever on a permanently-unreadable
    // result. isTerminalOrderStatus (@sethu/domain) is the one place "is this order done" is
    // decided, mirroring ../../features/live/usePollInterval.ts's isTerminalBookingState.
    refetchInterval: ({ state }) =>
      state.data && !isTerminalOrderStatus(state.data.status) ? ORDER_PAYMENT_POLL_MS : false,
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
