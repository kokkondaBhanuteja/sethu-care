import { translate } from "@sethu/i18n";
import { queueToast, type ToastTone } from "@sethu/ui-web";
import type { ApiErrorCode } from "@sethu/api-client";

import { GENERIC_ERROR_KEY, errorCopyFor } from "./errorCopy";

// The queue, the three-toast cap, the auto-dismiss timer and the rendering all moved to
// @sethu/ui-web (Task 17 — this file used to mirror apps/customer/src/lib/toast/toastStore.ts
// exactly, and that duplication is what got promoted). What stays here, app-local, is the one thing
// the package must never do itself: resolving an error CODE to already-translated text. A component
// that resolved its own copy could not be reviewed in Storybook across three locales, which is the
// whole reason @sethu/ui-web must not import @sethu/i18n.
//
// Translated HERE, via `translate()` — i18next's non-hook accessor — not inside a render: this
// function is called from `lib/queryClient.ts`'s `MutationCache.onError`, built at module scope in
// main.tsx, which cannot call `useTranslation()`. That hook only ever runs once a mutation actually
// fails, well after `initI18n()` has resolved during boot, so the active locale is already loaded by
// the time this runs.
//
// An error CODE, not a message: normalizeError's message is the server's English statusText
// whenever there is one, and this app ships in Hindi and Telugu too.

/** Callable from outside React — the whole reason this app's toast surface exists. See
 *  `lib/queryClient.ts`'s `MutationCache.onError`. */
export function showToast(code: ApiErrorCode, tone: ToastTone = "danger"): void {
  const title = translate(errorCopyFor(code)?.title ?? GENERIC_ERROR_KEY);
  queueToast({ title, tone });
}
