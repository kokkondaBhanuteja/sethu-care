import { Search, UserRound } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { EmptyState } from "../../components/ui/EmptyState";
import { SkeletonList } from "../../components/ui/Skeleton";
import { ROUTES } from "../../routes/routes.constants";
import { CustomerResultRow } from "./CustomerResultRow";
import type { RecentLookup } from "./recentLookups";
import type { UseCustomerLookupResult } from "./useCustomerLookup";

/**
 * The §6.23 states: idle (recent lookups, or a first-use prompt), searching (skeleton), results,
 * and no-results with tips. Idle short-circuits before the QueryBoundary because the search query
 * is disabled until the term is long enough — an empty box is not a failed search.
 */
export function CustomerResults({ lookup }: { lookup: UseCustomerLookupResult }) {
  const { t } = useTranslation("adminCustomers");

  if (!lookup.isSearching) return <IdleState recent={lookup.recent} />;

  return (
    <QueryBoundary
      query={lookup.query}
      skeleton={<SkeletonList rows={4} rowClassName="h-row-72" label={t("lookup.searching")} />}
      isEmpty={(rows) => rows.length === 0}
      empty={
        <EmptyState
          icon={Search}
          title={t("lookup.noResultsTitle")}
          body={t("lookup.noResultsBody")}
        />
      }
    >
      {(rows) => (
        <ul className="flex flex-col gap-2">
          {rows.map((customer) => (
            <li key={customer.id}>
              <CustomerResultRow customer={customer} onOpen={lookup.remember} />
            </li>
          ))}
        </ul>
      )}
    </QueryBoundary>
  );
}

function IdleState({ recent }: { recent: readonly RecentLookup[] }) {
  const { t } = useTranslation("adminCustomers");

  if (recent.length === 0) {
    return (
      <EmptyState icon={UserRound} title={t("lookup.idleTitle")} body={t("lookup.idleBody")} />
    );
  }

  return (
    <div>
      <p className="mb-2 text-table-head font-medium uppercase tracking-wider text-faint">
        {t("lookup.recent")}
      </p>
      <ul className="flex flex-col gap-2">
        {recent.map((entry) => (
          <li key={entry.id}>
            <Link
              to={ROUTES.customerDetail(entry.id)}
              className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-3 transition-colors hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate text-body font-medium text-ink">{entry.name}</span>
              <span className="shrink-0 text-label text-text-3">{entry.maskedPhone}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
