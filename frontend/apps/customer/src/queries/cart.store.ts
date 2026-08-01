import { create } from "zustand";
import { loadPreference, savePreference } from "@sethu/core";

import type { CartLine } from "./cart.types";

// THE APP-SHARED CART. Promoted here (Part 3.2's rule: shared by 2+ features moves to the parent)
// because features/store's product detail screen ADDS lines to it and features/cart owns every
// screen that reads, edits and clears it — neither feature may import the other directly.
//
// WHY CLIENT-STATE AT ALL. C1/C2's design has no "draft cart" table or endpoint: order_items only
// exists once checkout runs (internal/order.Service.Checkout). A cart the customer is still
// building is not a purchase yet — there is nothing server-side to attach it to, and inventing a
// table for it would mean writing (and reconciling) rows for carts abandoned before they ever
// become an order, which is most of them.
//
// WHY PERSISTED, not plain React state. "A cart that evaporates on refresh is a real complaint" —
// the exact failure ../features/booking/draft.store.ts's own reasoning already covers for the
// in-progress booking: a customer adds a washing machine, backgrounds the app to compare prices
// elsewhere, and comes back to nothing. Persisting via @sethu/core's storage adapter (the same one
// the booking draft and the language preference use) survives a reload and an app restart without
// a server round trip.
//
// The tradeoff this accepts: a cart added on one device does not appear on another, and stock/price
// can move between "added to cart" and "checked out" — both already true of the backend's own
// design (checkout CHECKS stock and FREEZES price at that moment, never earlier — see
// internal/order's CLAUDE.md). A single-device, best-effort cart costs nothing extra on top of that
// already-accepted race; a server cart would not remove it, only move where it lives.

const CART_STORAGE_KEY = "sethu.cart";

interface CartState {
  lines: CartLine[];
  /** True once the persisted cart has been read, so a screen can wait rather than assume empty. */
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  /** Adds a line, or increments an existing one by `quantity` (default 1) — mirrors
   *  internal/order's own mergeLines reasoning, but merges eagerly so the customer sees one row,
   *  not two, for the same appliance. */
  addLine: (line: Omit<CartLine, "quantity">, quantity?: number) => void;
  /** quantity < 1 removes the line — there is no zero-quantity row to render. */
  setQuantity: (productId: string, quantity: number) => void;
  removeLine: (productId: string) => void;
  clear: () => void;
}

function isCartLine(value: unknown): value is CartLine {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<CartLine>;
  return (
    typeof candidate.productId === "string" &&
    typeof candidate.brand === "string" &&
    typeof candidate.model === "string" &&
    typeof candidate.unitPricePaise === "number" &&
    typeof candidate.quantity === "number" &&
    candidate.quantity > 0
  );
}

function parseLines(raw: string | null): CartLine[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCartLine);
  } catch {
    // Corrupt storage is an empty cart, not a crash — the same tolerance draft.store.ts's
    // parseDraft applies to a value it cannot make sense of.
    return [];
  }
}

function persist(lines: CartLine[]): void {
  void savePreference(CART_STORAGE_KEY, JSON.stringify(lines));
}

export const useCartStore = create<CartState>((set, get) => ({
  lines: [],
  isHydrated: false,

  hydrate: async () => {
    const stored = await loadPreference(CART_STORAGE_KEY);
    set({ lines: parseLines(stored), isHydrated: true });
  },

  addLine: (line, quantity = 1) => {
    const current = get().lines;
    const existing = current.find((entry) => entry.productId === line.productId);
    const next = existing
      ? current.map((entry) =>
          entry.productId === line.productId
            ? { ...entry, quantity: entry.quantity + quantity }
            : entry,
        )
      : [...current, { ...line, quantity }];
    set({ lines: next });
    persist(next);
  },

  setQuantity: (productId, quantity) => {
    const current = get().lines;
    const next =
      quantity < 1
        ? current.filter((entry) => entry.productId !== productId)
        : current.map((entry) => (entry.productId === productId ? { ...entry, quantity } : entry));
    set({ lines: next });
    persist(next);
  },

  removeLine: (productId) => {
    const next = get().lines.filter((entry) => entry.productId !== productId);
    set({ lines: next });
    persist(next);
  },

  clear: () => {
    set({ lines: [] });
    persist([]);
  },
}));
