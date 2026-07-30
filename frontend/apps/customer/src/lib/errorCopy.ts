import { API_ERROR_CODES, type ApiErrorCode } from "@sethu/api-client";

// The ONE map from an error code to translation keys.
//
// WHY THIS FILE EXISTS. `normalizeError` fills `ApiError.message` from the server's `statusText` when
// there is one — English strings like "Not Found" and "Unprocessable Entity", produced by the server
// rather than by us. The admin console can live with that because it is English-only by spec. This app
// ships in Hindi and Telugu, so rendering `message` puts raw English in the middle of a translated
// screen at exactly the moment something has already gone wrong.
//
// Every surface that reports a failure — ErrorState and the toast — reads copy from here instead, so
// there is one place to add a code and no way for one surface to drift into rendering the raw string.

export interface ErrorCopyKeys {
  /** Key in the `common` namespace. */
  readonly title: string;
  /** Optional supporting line, also in `common`. */
  readonly body?: string;
}

const COPY: Readonly<Record<string, ErrorCopyKeys>> = {
  [API_ERROR_CODES.network]: { title: "errors.network", body: "offline.banner" },
  [API_ERROR_CODES.timeout]: { title: "errors.network", body: "offline.banner" },
  [API_ERROR_CODES.notFound]: { title: "errors.notFound", body: "notFound.subtitle" },
};

/** Copy for a code, or null when there is none — the caller falls back to the generic sentence. */
export function errorCopyFor(code: ApiErrorCode): ErrorCopyKeys | null {
  return COPY[code] ?? null;
}

/** The fallback every surface uses for a code with no bespoke copy. Never the raw message. */
export const GENERIC_ERROR_KEY = "errors.generic";
