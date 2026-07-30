import { AlertTriangle, WifiOff } from "lucide-react";
import { API_ERROR_CODES, type ApiError } from "@sethu/api-client";
import { useTranslation } from "@sethu/i18n";
import { Button } from "@sethu/ui-web";

export interface ErrorStateProps {
  error: ApiError;
  /** Offered only when the error is retryable — see the note below. */
  onRetry?: (() => void) | undefined;
}

// Copy is keyed off `error.code`, and `error.message` is NEVER rendered.
//
// THIS IS THE WHOLE POINT OF THE COMPONENT. normalizeError fills `message` from `response.statusText`
// — English strings like "Not Found" and "Unprocessable Entity" produced by the server, not by us. The
// console can live with that because it is English-only by spec. This app ships in Hindi and Telugu,
// so rendering `message` puts raw English HTTP status text in the middle of a translated screen, for
// the customer, at exactly the moment something has already gone wrong.
//
// A code we have no copy for falls back to the generic sentence rather than leaking the raw message.
const COPY_KEYS: Readonly<Record<string, { title: string; body: string }>> = {
  [API_ERROR_CODES.network]: { title: "errors.network", body: "offline.banner" },
  [API_ERROR_CODES.timeout]: { title: "errors.network", body: "offline.banner" },
  [API_ERROR_CODES.notFound]: { title: "errors.notFound", body: "notFound.subtitle" },
};

export function ErrorState({ error, onRetry }: ErrorStateProps) {
  const { t } = useTranslation("common");
  const copy = COPY_KEYS[error.code];
  const isOffline =
    error.code === API_ERROR_CODES.network || error.code === API_ERROR_CODES.timeout;
  const Icon = isOffline ? WifiOff : AlertTriangle;

  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <Icon className="size-8 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-ink">
        {copy ? t(copy.title) : t("errors.generic")}
      </p>
      {copy ? <p className="max-w-xs text-sm text-muted">{t(copy.body)}</p> : null}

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
