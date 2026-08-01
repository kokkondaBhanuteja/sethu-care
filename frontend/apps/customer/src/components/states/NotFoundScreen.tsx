import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

/** The catch-all 404 route (ROUTE_PATTERNS.notFound = "*") — a full screen, not the smaller inline
 *  "not found" div several feature screens render for a missing RECORD (a booking, a product).
 *  Pulled out of App.tsx so the route table itself stays under the app's own 150-line cap. */
export function NotFoundScreen() {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("notFound.title")}
          showBack
          backLabel={t("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
    >
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
        <p className="text-base font-semibold text-ink">{t("notFound.title")}</p>
        <p className="max-w-xs text-sm text-muted">{t("notFound.subtitle")}</p>
      </div>
    </MobileShell>
  );
}
