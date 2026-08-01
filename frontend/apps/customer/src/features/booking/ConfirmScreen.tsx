import { useCallback } from "react";
import { useNavigate } from "react-router";
import { currentPlatform } from "@sethu/core";
import { applyDiscountBps, formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { useSubscription } from "../../queries/useSubscription";
import { ROUTES } from "../../routes/routes.constants";
import { BookingPriceSummary } from "./BookingPriceSummary";
import { useBookingDraft } from "./draft.store";
import { usePlaceBooking } from "./usePlaceBooking";

/**
 * The last screen before a technician is dispatched. THE TWO-CALL RULE (createDraftBooking then a
 * separate CONFIRM transition, and why a retry must resume rather than repeat) lives in
 * `usePlaceBooking.ts` and `booking/CLAUDE.md` — this file is layout plus the pricing preview below.
 *
 * THE PRICE SHOWN HERE IS A PREVIEW, not the authoritative one. The backend only resolves and
 * returns the real `quoted_total_paise`/`list_total_paise` inside `createDraftBooking`'s own call
 * (`internal/booking`'s `Create` — the one place a discount is ever actually applied), which does
 * not run until "Place booking" is tapped. A member needs to see the discounted total, list price
 * struck through, BEFORE that tap, so this screen computes the same number itself via
 * `applyDiscountBps` against the customer's own `useSubscription()` read — provably identical to
 * the backend's for the same list price and discount bps (`discountPreview.test.ts`). Every screen
 * reached AFTER a booking exists (live tracking, history) renders the booking's own authoritative
 * total instead; this preview is never a substitute for that.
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
  const membership = useSubscription();

  const listPaise = draft?.pricePaise ?? 0;
  // 0 for a non-member, and also for a read that is still loading or has failed — see
  // useSubscription's own doc comment on why those share one fallback. applyDiscountBps(x, 0) is
  // exactly x, so totalPaise then equals listPaise and BookingPriceSummary renders its plain,
  // no-strikethrough state — the same single total this screen has always shown.
  const totalPaise = applyDiscountBps(listPaise, membership?.discountBps ?? 0);

  const onPlaced = useCallback(
    (bookingId: string) => {
      // The draft has done its job; the booking is now the source of truth.
      clearDraft();
      void navigate(ROUTES.booking(bookingId), { replace: true });
    },
    [clearDraft, navigate],
  );
  const { place, isPlacing, error } = usePlaceBooking({
    draft,
    onBookingIdCreated: setBookingId,
    onPlaced,
  });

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
          caption={draft ? t("book.total", { amount: formatPaise(totalPaise) }) : undefined}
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
          <BookingPriceSummary listPaise={listPaise} totalPaise={totalPaise} />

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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-card border border-border bg-surface p-4">
      <span className="text-sm text-muted">{label}</span>
      <span className="min-w-0 text-right text-base text-ink">{value}</span>
    </div>
  );
}
