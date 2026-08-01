import { Link } from "react-router";
import { ShoppingCart } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { ROUTES } from "../../routes/routes.constants";

/**
 * The one hand-off from browsing into the cart — a plain route link, not a cart-feature import.
 * Store's own CLAUDE.md used to say "no sibling-feature imports; there is nowhere to hand off to
 * yet (no cart)" — C2 is that hand-off, added deliberately as a route reference rather than a
 * `features/cart` import, so this feature still never reaches into a sibling's internals (no item
 * count badge here for the same reason: a badge would need this feature to read the cart store).
 *
 * Shared by StoreScreen and ProductDetailScreen's AppBars — both tab-adjacent surfaces a customer
 * reaches the cart from.
 */
export function CartLink() {
  const { t } = useTranslation("store");

  return (
    <Link
      to={ROUTES.cart}
      aria-label={t("nav.cart")}
      className="flex size-10 items-center justify-center rounded-md text-ink hover:bg-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <ShoppingCart className="size-5" aria-hidden="true" />
    </Link>
  );
}
