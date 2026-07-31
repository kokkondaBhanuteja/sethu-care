import { create } from "zustand";
import { loadPreference, savePreference } from "@sethu/core";

import type { TechnicianSession } from "./auth.types";

// Mirrors @sethu/core's session store (zustand + the storage adapter's save/loadPreference, which
// is how a Capacitor secure-storage adapter will replace localStorage later without this file
// changing) — but under its OWN key, `sethu.provider.session`, rather than @sethu/core's shared
// `sethu.jwt`/`sethu.user` keys.
//
// A PROVIDER-SPECIFIC KEY IS REQUIRED, not a style choice: the customer and provider builds can
// share a WebView origin in development, and one app's sign-in overwriting the other's token is a
// 403 that reads like a backend bug, not a storage collision. The whole session (token +
// technicianId + name) is persisted as one JSON blob under one key, rather than two keys the way
// @sethu/core splits token/user, because there is only the one provider-specific key to protect.
const SESSION_STORAGE_KEY = "sethu.provider.session";

export type SessionStatus = "loading" | "authenticated" | "unauthenticated";

interface ProviderSessionState {
  token: string | null;
  technicianId: string | null;
  name: string | null;
  status: SessionStatus;
  /** Read the persisted session on app start; sets status to authenticated/unauthenticated. */
  hydrate: () => Promise<void>;
  /** Persist the session after a successful OTP verification. */
  signIn: (session: TechnicianSession) => Promise<void>;
  /** Clear the session (sign-out, or a 401 from configureApiClient's onUnauthorized). */
  signOut: () => Promise<void>;
}

/** Narrow a persisted blob back to a TechnicianSession, discarding anything that no longer fits. */
function parseSession(raw: string | null): TechnicianSession | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const candidate = parsed as Partial<TechnicianSession>;
    if (typeof candidate.token !== "string" || typeof candidate.technicianId !== "string") {
      return null;
    }
    return candidate as TechnicianSession;
  } catch {
    return null;
  }
}

export const useSession = create<ProviderSessionState>((set) => ({
  token: null,
  technicianId: null,
  name: null,
  status: "loading",
  hydrate: async () => {
    const session = parseSession(await loadPreference(SESSION_STORAGE_KEY));
    set({
      token: session?.token ?? null,
      technicianId: session?.technicianId ?? null,
      name: session?.name ?? null,
      status: session ? "authenticated" : "unauthenticated",
    });
  },
  signIn: async (session) => {
    await savePreference(SESSION_STORAGE_KEY, JSON.stringify(session));
    set({
      token: session.token,
      technicianId: session.technicianId,
      name: session.name ?? null,
      status: "authenticated",
    });
  },
  signOut: async () => {
    // Emptied rather than removed — @sethu/core exposes save/loadPreference (an arbitrary-key
    // read/write pair) but no delete-by-key primitive, and an empty string parses back to "no
    // session" the same way a missing one does.
    await savePreference(SESSION_STORAGE_KEY, "");
    set({ token: null, technicianId: null, name: null, status: "unauthenticated" });
  },
}));
