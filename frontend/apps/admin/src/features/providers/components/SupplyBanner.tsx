import { AlertTriangle } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { IconChip } from "@sethu/ui-web";

import { Card } from "../../../components/ui/Card";
import { Icon } from "../../../components/ui/Icon";
import { ROUTES } from "../../../routes/routes.constants";
import type { ZoneSupply } from "../providers.types";

export interface SupplyBannerProps {
  shortfall: ZoneSupply;
}

/**
 * Supply is the constraint this product lives or dies by, so the shortfall is a tinted warning
 * Card above the roster rather than a chip in the toolbar.
 *
 * There is deliberately no healthy counterpart: a permanent "supply is fine" band would train the
 * eye to skip exactly the place the warning appears (BOX 21 / M35). Callers render nothing when
 * `shortfall` is null.
 */
export function SupplyBannerDesktop({ shortfall }: SupplyBannerProps) {
  const { t } = useTranslation("adminProviders");

  return (
    <Card tone="warning" edge="warning" role="status">
      {/* Icon in its own column with the title and detail stacked beside it, so the two text
          lines share one left edge — a CardHeader/CardContent split left the detail under the
          icon instead of under the title. "View zone" tops out level with the title. */}
      <div className="flex items-start gap-3">
        <IconChip accent="amber" look="soft">
          <AlertTriangle aria-hidden />
        </IconChip>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-warning-fg">
            {t("roster.supplyLowTitle", { zone: shortfall.zone })}
          </p>
          <p className="mt-0.5 text-sm text-ink">
            {t("roster.supplyLowDetail", {
              online: shortfall.onlineCount,
              threshold: shortfall.threshold,
            })}
          </p>
        </div>
        <Link
          className="shrink-0 text-sm font-medium text-link underline"
          to={ROUTES.liveMap}
        >
          {t("roster.supplyViewZone")}
        </Link>
      </div>
    </Card>
  );
}

export function SupplyCardMobile({ shortfall }: SupplyBannerProps) {
  const { t } = useTranslation("adminProviders");

  return (
    <Link to={ROUTES.liveMap} className="block">
      <Card tone="warning" edge="warning" density="tight">
        <div className="flex items-start gap-s2">
          <Icon glyph={AlertTriangle} className="text-warning" />
          <div className="grow">
            <span className="block text-label font-semibold text-warning">
              {t("roster.supplyLowTitle", { zone: shortfall.zone })}
            </span>
            <span className="mt-s1 block text-label text-text-1">
              {t("roster.supplyLowDetail", {
                online: shortfall.onlineCount,
                threshold: shortfall.threshold,
              })}
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
