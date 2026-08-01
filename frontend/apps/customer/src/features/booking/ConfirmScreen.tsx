import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { normalizeError, type ApiError } from "@sethu/api-client";
import { currentPlatform } from "@sethu/core";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { ROUTES } from "../../routes/routes.constants";
import { confirmBooking, createDraftBooking } from "./booking.api";
import { useBookingDraft } from "./draft.store";

/**
 * The last screen before a technician is dispatched.
 *
 * CONFIRMING IS TWO CALLS, and this screen is where that is handled. createBooking makes a DRAFT and
 * accepts an Idempotency-Key; the CONFIRM transition does not accept one. So a failure between them
 * leaves a booking created but unconfirmed — and a retry must resume at CONFIRM rather than create a
 * second booking and send two technicians to one address.
 *
 * The draft store records the booking id the instant step one succeeds, which is what lets the retry
 * tell those two situations apart. The id survives a reload, so even a crash between the two calls
 * resumes correctly.
 */
export function ConfirmScreen() {
  const { t } = useTranslation("booking");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const platform = currentPlatform();

  const draft = useBookingDraft((state) => state.draft);
  const isHydrated = useBookingDraft((state) => state.isHydrated);
  const setBookingId = useBookingDraft((state) => state.setBookingId);
  const clearDraft = useBookingDraft((state) => state.clear);

  const [isPlacing, setIsPlacing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const place = useCallback(async () => {
    if (!draft?.addressId) return;
    setIsPlacing(true);
    setError(null);

    try {
      // RESUME, don't repeat. A present bookingId means step one already succeeded — possibly on a
      // previous attempt, possibly before a crash — so go straight to CONFIRM.
      let bookingId = draft.bookingId;

      if (!bookingId) {
        const created = await createDraftBooking({
          addressId: draft.addressId,
          variantId: draft.variantId,
          // The key is derived from the draft, so a retry of the same intent carries the SAME key and
          // the server returns the original booking instead of making another.
          idempotencyKey: `${draft.serviceId}:${draft.variantId}:${draft.addressId}`,
        });
        if (!created) {
          setError(normalizeError(null, ""));
          return;
        }
        bookingId = created.bookingId;
        // Persist BEFORE confirming. If CONFIRM throws, or the app dies, the next attempt must find
        // this id — otherwise it creates a second booking.
        setBookingId(bookingId);
      }

      await confirmBooking(bookingId);
      // The draft has done its job; the booking is now the source of truth.
      clearDraft();
      void navigate(ROUTES.booking(bookingId), { replace: true });
    } catch (thrown) {
      setError(normalizeError(thrown, ""));
    } finally {
      setIsPlacing(false);
    }
  }, [draft, setBookingId, clearDraft, navigate]);

  if (isHydrated && (!draft || !draft.addressId)) {
    return (
      <MobileShell
        appBar={
          <AppBar
            title={t("book.cta")}
            showBack
            backLabel={tCommon("actions.back")}
            onBack={() => void navigate(-1)}
          />
        }
      >
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-base font-semibold text-ink">{tCommon("empty.title")}</p>
          <Button onClick={() => void navigate(ROUTES.home, { replace: true })}>
            {tCommon("nav.home")}
          </Button>
        </div>
      </MobileShell>
    );
  }

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("book.cta")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
      platform={platform}
      actionBar={
        <ActionBar
          platform={platform}
          caption={draft ? t("book.total", { amount: formatPaise(draft.pricePaise) }) : undefined}
        >
          <Button
            className="h-12 w-full"
            disabled={isPlacing || !draft}
            onClick={() => void place()}
          >
            {isPlacing ? t("book.confirming") : t("book.cta")}
          </Button>
        </ActionBar>
      }
    >
      {draft ? (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-4">
          <Row label={t("detail.duration")} value={draft.serviceName} />
          <Row label={t("book.cta")} value={draft.variantName} />
          <Row label={t("book.total")} value={formatPaise(draft.pricePaise)} emphasise />

          {/* A booking that was created but not confirmed. Say so plainly: the retry resumes rather
              than starting again, and a customer who saw a failure needs to know they are not about to
              be charged twice. */}
          {draft.bookingId ? (
            <p className="rounded-card border border-border bg-inset p-3 text-sm text-muted">
              {t("status.pending")}
            </p>
          ) : null}

          {error ? <ErrorState error={error} onRetry={() => void place()} /> : null}
        </div>
      ) : null}
    </MobileShell>
  );
}

function Row({
  label,
  value,
  emphasise = false,
}: {
  label: string;
  value: string;
  emphasise?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-card border border-border bg-surface p-4">
      <span className="text-sm text-muted">{label}</span>
      <span
        className={
          emphasise ? "text-base font-semibold text-ink" : "min-w-0 text-right text-base text-ink"
        }
      >
        {value}
      </span>
    </div>
  );
}
