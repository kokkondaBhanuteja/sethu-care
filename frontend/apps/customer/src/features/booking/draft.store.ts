import { create } from "zustand";
import { loadPreference, savePreference } from "@sethu/core";

// The booking a customer is part-way through, held across screens AND across the sign-in round trip.
//
// WHY IT IS PERSISTED, not just React state. Tapping Book on the service screen sends an anonymous
// customer through RequireAuth to sign-in. That is a full route change, and on a reload — or an OTP
// SMS opened in another app on a device that then evicts the WebView — in-memory state is gone. The
// customer would come back signed in, to a confirm screen with nothing selected, having no idea what
// they lost. Persisting the draft is what makes the sign-in detour invisible.
//
// WHY IT HOLDS bookingId. createBooking accepts an Idempotency-Key; transitionBooking does NOT. One
// tap on Confirm fires both, so if CONFIRM fails after the booking was created, a retry must resume at
// CONFIRM rather than create a second booking. Storing the returned id is the only way the retry can
// tell those two situations apart.

const DRAFT_KEY = "sethu.bookingDraft";

export interface BookingDraft {
  serviceId: string;
  serviceName: string;
  variantId: string;
  variantName: string;
  pricePaise: number;
  /** Chosen on the address screen; null until then. */
  addressId: string | null;
  /**
   * Set once createBooking has succeeded. Its presence means a booking EXISTS server-side and a retry
   * must resume at CONFIRM — never create another.
   */
  bookingId: string | null;
}

interface DraftState {
  draft: BookingDraft | null;
  /** True until the persisted draft has been read, so a screen can wait rather than assume none. */
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  /** Start a draft from the service screen. Replaces any earlier one — one booking at a time. */
  start: (draft: Omit<BookingDraft, "addressId" | "bookingId">) => void;
  setAddress: (addressId: string) => void;
  setBookingId: (bookingId: string) => void;
  clear: () => void;
}

function parseDraft(raw: string | null): BookingDraft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const candidate = parsed as Partial<BookingDraft>;
    // A draft missing any of these cannot produce a booking, so it is discarded rather than half
    // restored — a confirm screen with a price but no variant is worse than starting again.
    if (
      typeof candidate.serviceId !== "string" ||
      typeof candidate.variantId !== "string" ||
      typeof candidate.pricePaise !== "number"
    ) {
      return null;
    }
    return {
      serviceId: candidate.serviceId,
      serviceName: candidate.serviceName ?? "",
      variantId: candidate.variantId,
      variantName: candidate.variantName ?? "",
      pricePaise: candidate.pricePaise,
      addressId: candidate.addressId ?? null,
      bookingId: candidate.bookingId ?? null,
    };
  } catch {
    return null;
  }
}

export const useBookingDraft = create<DraftState>((set, get) => ({
  draft: null,
  isHydrated: false,

  hydrate: async () => {
    const stored = await loadPreference(DRAFT_KEY);
    set({ draft: parseDraft(stored), isHydrated: true });
  },

  start: (draft) => {
    const next: BookingDraft = { ...draft, addressId: null, bookingId: null };
    set({ draft: next });
    void savePreference(DRAFT_KEY, JSON.stringify(next));
  },

  setAddress: (addressId) => {
    const current = get().draft;
    if (!current) return;
    const next = { ...current, addressId };
    set({ draft: next });
    void savePreference(DRAFT_KEY, JSON.stringify(next));
  },

  setBookingId: (bookingId) => {
    const current = get().draft;
    if (!current) return;
    const next = { ...current, bookingId };
    set({ draft: next });
    // Written synchronously into the store AND persisted, because this is the value that stops a
    // retry from creating a second booking.
    void savePreference(DRAFT_KEY, JSON.stringify(next));
  },

  clear: () => {
    set({ draft: null });
    void savePreference(DRAFT_KEY, "");
  },
}));
