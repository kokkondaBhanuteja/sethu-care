import { AlertTriangle, WifiOff } from "lucide-react";
import { API_ERROR_CODES, type ApiError } from "@sethu/api-client";

import { GENERIC_ERROR_KEY, errorCopyFor } from "../../lib/errorCopy";
import { useTranslation } from "@sethu/i18n";
import { Button } from "@sethu/ui-web";

export interface ErrorStateProps {
  error: ApiError;
  /** Offered only when the error is retryable — see the note below. */
  onRetry?: (() => void) | undefined;
}

// Copy comes from lib/errorCopy, shared with the toast so the two cannot drift — and so neither ever
// renders `error.message`, which holds the server's English statusText.

export function ErrorState({ error, onRetry }: ErrorStateProps) {
  const { t } = useTranslation("common");
  const copy = errorCopyFor(error.code);
  const isOffline =
    error.code === API_ERROR_CODES.network || error.code === API_ERROR_CODES.timeout;
  const Icon = isOffline ? WifiOff : AlertTriangle;

  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <Icon className="size-8 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-ink">
        {copy ? t(copy.title) : t(GENERIC_ERROR_KEY)}
      </p>
      {copy?.body ? <p className="max-w-xs text-sm text-muted">{t(copy.body)}</p> : null}

      {/* Retry is offered only when repeating the request could plausibly work. A Retry button on a
          403 is a button that cannot ever succeed, and tapping it twice teaches the customer that
          the app is broken rather than that the answer is no. */}
      {onRetry && error.retryable ? (
        <Button variant="outline" onClick={onRetry} className="mt-1">
          {t("actions.retry")}
        </Button>
      ) : null}
    </div>
  );
}
