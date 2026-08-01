import { useIsDesktop } from "../hooks/useBreakpoint";
import { ProductsListDesktop } from "../features/products/ProductsList.desktop";
import { ProductsListMobile } from "../features/products/ProductsList.mobile";

/**
 * Route target for `/products` (slice C1's appliance-store catalogue). Desktop-only by product
 * rule (`SurfaceGuard` in `routes/AppRoutes.tsx` renders the "Best on desktop" notice on a phone),
 * but the list still picks a shell variant like every other list page — a deep link opened after a
 * later desktop-widening change should not have to be revisited here.
 */
export default function ProductsPage() {
  return useIsDesktop() ? <ProductsListDesktop /> : <ProductsListMobile />;
}
