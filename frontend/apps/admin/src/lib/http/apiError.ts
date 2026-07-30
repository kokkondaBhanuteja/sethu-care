// This module MOVED to @sethu/api-client, so the customer and provider apps can narrow errors the
// same way instead of each growing their own shape. This file stays as a re-export because 39 files
// in the console import from this path and rewriting all of them would bury the actual change in
// import churn; the local test also keeps testing the real implementation through it.
//
// New code should import from "@sethu/api-client" directly.

export {
  API_ERROR_CODES,
  apiError,
  isApiError,
  normalizeError,
  type ApiError,
  type ApiErrorCode,
} from "@sethu/api-client";
