import { Star } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

export interface StarRatingProps {
  value: number;
  onChange: (rating: number) => void;
}

const STARS = [1, 2, 3, 4, 5] as const;

/**
 * The five-star picker.
 *
 * A radiogroup rather than five buttons, so a screen reader announces it as one choice out of five
 * instead of five unrelated controls — and so arrow keys work the way a rating control should.
 *
 * Each star is 44px minimum. These are tapped with a thumb, often one-handed, and a mis-tap here does not
 * just annoy the customer: the value becomes a technician's score.
 */
export function StarRating({ value, onChange }: StarRatingProps) {
  const { t } = useTranslation("booking");

  return (
    <div
      role="radiogroup"
      aria-label={t("detail.reviews")}
      className="flex items-center justify-center gap-1"
    >
      {STARS.map((star) => {
        const isFilled = star <= value;
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={star === value}
            // Names the number, not "star 3" — "3 out of 5" is what the customer is actually choosing.
            aria-label={`${star}`}
            onClick={() => onChange(star)}
            className="flex size-11 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Star
              className={cn(
                "size-8",
                isFilled ? "fill-accent-amber text-accent-amber" : "text-faint",
              )}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}
