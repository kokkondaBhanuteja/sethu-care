import { useState } from "react";
import { ImageOff } from "lucide-react";

import { cn } from "../lib/cn";

export interface AspectImageProps {
  /** Omit entirely (rather than passing "") when the catalogue has nothing to show — both render the fallback. */
  src?: string;
  /** Required even when `src` is absent: a reviewer with a screen reader still needs to know what belongs here. */
  alt: string;
  /** Width ÷ height, e.g. `16 / 9`. Reserves the box before the image arrives so the layout never jumps. */
  aspectRatio: number;
  className?: string;
  /** @default "lazy" — pass "eager" only for the one hero image above the fold. */
  loading?: "lazy" | "eager";
}

/**
 * A photograph in a fixed box: reserves its aspect ratio before the network responds, and falls back
 * to a plain tinted tile — never a blank card — when `src` is absent or the request fails.
 *
 * WHY THIS EXISTS: the catalogue's photography is sourced from a client-side slug→URL lookup today
 * (see apps/customer's `features/catalog/catalog.images.ts`), which means an unmapped slug is a real,
 * expected case, not a bug — this component is what makes that case look deliberate instead of broken.
 *
 * `aspectRatio` is a plain numeric CSS value (`style`), the same precedent MobileShell/AppBar/ActionBar
 * already set for safe-area insets — it is data the caller supplies, not a design token, so the "no
 * arbitrary Tailwind values" rule does not apply to it.
 */
export function AspectImage({
  src,
  alt,
  aspectRatio,
  className,
  loading = "lazy",
}: AspectImageProps) {
  const [hasFailed, setHasFailed] = useState(false);
  const showFallback = !src || hasFailed;

  return (
    <div
      className={cn("relative shrink-0 overflow-hidden bg-inset", className)}
      style={{ aspectRatio }}
    >
      {showFallback ? (
        <div
          className="absolute inset-0 flex items-center justify-center"
          role="img"
          aria-label={alt}
        >
          <ImageOff className="size-6 text-faint" aria-hidden="true" />
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          decoding="async"
          onError={() => setHasFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </div>
  );
}
