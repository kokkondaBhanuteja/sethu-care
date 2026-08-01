import { useMemo } from "react";
import { useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell, Skeleton } from "@sethu/ui-web";

import { useCartStore } from "../../queries/cart.store";
import { ROUTES } from "../../routes/routes.constants";
import { CartBody } from "./CartBody";
import { CartEmpty } from "./CartEmpty";
import { submitCheckout } from "./cart.api";

/**
 * The cart: line list, running total, checkout. Behind RequireAuth (App.tsx) — checkout is role
 * CUSTOMER only, so there is nothing useful for an anonymous visitor to do here.
 *
 * No QueryBoundary: the cart itself is not a server read (see cart.store.ts's own doc for why it
 * is client-state), so its data states are `isHydrated` (loading) and `lines.length === 0`
 * (empty) rather than a query's isLoading/isError. A failed CHECKOUT is a WRITE failure, surfaced
 * by the app-wide mutation-error toast (lib/query/queryClient.ts) — the same reasoning
 * ../booking/ConfirmScreen.tsx and every other write-heavy screen in this app already relies on,
 * so this screen does not duplicate an inline error banner for it.
 */
export function CartScreen() {
  const { t } = useTranslation("cart");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const platform = currentPlatform();

  const lines = useCartStore((state) => state.lines);
  const isHydrated = useCartStore((state) => state.isHydrated);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const removeLine = useCartStore((state) => state.removeLine);
  const clear = useCartStore((state) => state.clear);

  const totalPaise = useMemo(
    () => lines.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0),
    [lines],
  );

  const checkout = useMutation({
    // submitCheckout returns null only if the (successful, 2xx) response could not be mapped — a
    // REAL failure, not "nothing to do". Throwing here, instead of a silent early return in
    // onSuccess, is what makes TanStack Query treat it as a failed mutation: the app-wide
    // mutation-error toast (lib/query/queryClient.ts) fires, and — just as important — the cart is
    // NOT cleared and the customer is NOT navigated away from an order that may already exist
    // server-side with nothing on screen to show for it.
    mutationFn: async () => {
      const placed = await submitCheckout(lines);
      if (!placed) {
        throw new Error("Checkout succeeded but the order response could not be read");
      }
      return placed;
    },
    onSuccess: (order) => {
      // The order is placed; the cart has done its job. Cleared BEFORE navigating, same ordering
      // ../booking/ConfirmScreen.tsx uses once a booking exists — nothing left to lose on the way.
      clear();
      void navigate(ROUTES.orderPayment(order.id), { replace: true });
    },
  });

  function step(productId: string, delta: number) {
    const line = lines.find((entry) => entry.productId === productId);
    if (line) setQuantity(productId, line.quantity + delta);
  }

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("title")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
      platform={platform}
      actionBar={
        lines.length > 0 ? (
          <ActionBar
            platform={platform}
            caption={t("summary.total", { amount: formatPaise(totalPaise) })}
          >
            <Button
              className="h-12 w-full"
              disabled={checkout.isPending}
              onClick={() => void checkout.mutate()}
            >
              {checkout.isPending ? t("summary.placing") : t("summary.checkout")}
            </Button>
          </ActionBar>
        ) : undefined
      }
    >
      {!isHydrated ? (
        <CartSkeleton />
      ) : lines.length === 0 ? (
        <CartEmpty onBrowse={() => void navigate(ROUTES.store, { replace: true })} />
      ) : (
        <CartBody
          lines={lines}
          onIncrement={(productId) => step(productId, 1)}
          onDecrement={(productId) => step(productId, -1)}
          onRemove={removeLine}
        />
      )}
    </MobileShell>
  );
}

function CartSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-4" aria-busy="true">
      <Skeleton className="h-24 w-full rounded-card" />
      <Skeleton className="h-24 w-full rounded-card" />
    </div>
  );
}
