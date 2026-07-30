import { ShieldCheck, Star, User } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import type { LiveTechnician } from "./live.types";

/**
 * Who is coming to the customer's home.
 *
 * The product's single strongest differentiator against a gig marketplace is that these are salaried,
 * background-checked employees rather than strangers who signed up this morning — so this card carries a
 * name, an employee number and a face, not just a first name.
 */
export function TechnicianCard({ technician }: { technician: LiveTechnician }) {
  const { t } = useTranslation("live");

  return (
    <section className="flex items-center gap-3 rounded-card border border-border bg-surface p-4">
      {technician.photoUrl ? (
        <img
          src={technician.photoUrl}
          alt=""
          className="size-14 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-inset">
          <User className="size-7 text-muted" aria-hidden="true" />
        </span>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-base font-semibold text-ink">{technician.name}</p>

        {technician.employeeId ? (
          <p className="flex items-center gap-1 text-sm text-muted">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {t("technician.employeeId", { id: technician.employeeId })}
          </p>
        ) : null}

        {/* THE RATING TRAP. technicians.rating DEFAULTS TO 5.00, so an unrated technician looks
            flawless. Zero ratings renders "New" instead — a claim that is true, where five stars
            nobody gave is not. */}
        {technician.ratingCount > 0 ? (
          <p className="flex items-center gap-1 text-sm text-muted">
            <Star className="size-3.5" aria-hidden="true" />
            {t("technician.ratingCount", {
              rating: technician.rating.toFixed(1),
              count: technician.ratingCount,
            })}
          </p>
        ) : (
          <p className="text-sm text-muted">{t("technician.newTechnician")}</p>
        )}
      </div>
    </section>
  );
}
