import { useTranslation } from "@sethu/i18n";

import { Skeleton } from "../../components/ui/Skeleton";

/** Mirrors the profile layout — header, the two-thirds main column, the aside — so the record does
 *  not reflow when it arrives. */
export function CustomerProfileSkeleton() {
  const { t } = useTranslation("adminCustomers");

  return (
    <div className="flex flex-col gap-6" role="status" aria-busy aria-label={t("profile.loading")}>
      <Skeleton className="h-20 rounded-card" />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Skeleton className="h-40 rounded-card" />
          <Skeleton className="h-52 rounded-card" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28 rounded-card" />
          <Skeleton className="h-40 rounded-card" />
        </div>
      </div>
    </div>
  );
}
