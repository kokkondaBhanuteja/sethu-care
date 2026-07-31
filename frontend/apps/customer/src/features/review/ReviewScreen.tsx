import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { reviewBooking } from "@sethu/api-client";
import { normalizeError, type ApiError } from "@sethu/api-client";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell } from "@sethu/ui-web";

import { ROUTES } from "../../routes/routes.constants";
import { ReviewBody } from "./ReviewBody";

/** The backend accepts 1-5; anything else is a client bug, not a customer choice. */
const MIN_RATING = 1;

/**
 * Rate a completed booking.
 *
 * The rating drives `identity.RecomputeTechnicianRating`, so what a customer taps here becomes a
 * technician's score — which is why the comment is optional and the stars are not. Forcing a written
 * review to submit a rating is how you get a five-star tap and no signal at all.
 */
export function ReviewScreen() {
  const { bookingId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation("booking");
  const { t: tCommon } = useTranslation("common");
  const platform = currentPlatform();

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<ApiError | null>(null);

  const submit = useMutation({
    mutationFn: async () => {
      await reviewBooking({
        path: { id: bookingId },
        // The comment is omitted entirely when blank rather than sent as "", so an empty review is
        // absent in the data rather than an empty string somebody later has to interpret.
        body: { rating, ...(comment.trim() ? { comment: comment.trim() } : {}) },
        throwOnError: true,
      });
    },
    onSuccess: () => void navigate(ROUTES.bookings, { replace: true }),
    onError: (thrown) => setError(normalizeError(thrown, "")),
  });

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("detail.reviews")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
      platform={platform}
      actionBar={
        <ActionBar platform={platform}>
          <Button
            className="h-12 w-full"
            disabled={rating < MIN_RATING || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {tCommon("actions.done")}
          </Button>
        </ActionBar>
      }
    >
      <ReviewBody
        rating={rating}
        onRatingChange={setRating}
        comment={comment}
        onCommentChange={setComment}
        error={error}
        onRetry={() => submit.mutate()}
      />
    </MobileShell>
  );
}
