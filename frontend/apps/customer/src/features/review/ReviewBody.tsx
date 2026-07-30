import type { ApiError } from "@sethu/api-client";
import { useTranslation } from "@sethu/i18n";
import { Textarea } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { StarRating } from "./StarRating";

export interface ReviewBodyProps {
  rating: number;
  onRatingChange: (rating: number) => void;
  comment: string;
  onCommentChange: (comment: string) => void;
  error: ApiError | null;
  onRetry: () => void;
}

/**
 * The review form — PROPS ONLY.
 *
 * Extracted from ReviewScreen so it can be reviewed in Storybook: a component that owns its own mutation
 * can only be storied by faking a transport, which is a mock wearing a different hat.
 */
export function ReviewBody({
  rating,
  onRatingChange,
  comment,
  onCommentChange,
  error,
  onRetry,
}: ReviewBodyProps) {
  const { t } = useTranslation("booking");

  return (
    <div className="flex flex-col gap-5 p-4">
      <StarRating value={rating} onChange={onRatingChange} />

      {/* Optional on purpose. Forcing a written review in order to submit a rating produces a five-star
          tap and no signal at all — and the rating is what feeds the technician's score. */}
      <Textarea
        rows={4}
        placeholder={t("detail.reviews")}
        value={comment}
        onChange={(event) => onCommentChange(event.target.value)}
      />

      {error ? <ErrorState error={error} onRetry={onRetry} /> : null}
    </div>
  );
}
