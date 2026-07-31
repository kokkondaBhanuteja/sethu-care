import { create } from "zustand";
import type { ApiErrorCode } from "@sethu/api-client";

// Transient UI state, so zustand rather than TanStack Query. Mirrors
// apps/customer/src/lib/toast/toastStore.ts.
//
// WHY A MODULE-LEVEL STORE AND NOT ui-web's useToast: the query client is built in main.tsx, at
// module scope, outside React. Its MutationCache.onError cannot call a hook. A store can be
// written to from anywhere and read by a component inside the tree, which is the only shape that
// bridges the two.

export const TOAST_TONES = {
  danger: "danger",
  success: "success",
  info: "info",
} as const;

export type ToastTone = (typeof TOAST_TONES)[keyof typeof TOAST_TONES];

/** Long enough to read a sentence on a phone, short enough not to sit over the thing you tapped. */
const DEFAULT_DURATION_MS = 5_000;

export interface Toast {
  readonly id: number;
  /**
   * An error CODE, not a message.
   *
   * The toast is rendered inside React and translates this itself. Storing a message would mean
   * storing whatever normalizeError produced — the server's English statusText when there is one —
   * and this app ships in Hindi and Telugu too.
   */
  readonly code: ApiErrorCode;
  readonly tone: ToastTone;
  readonly durationMs: number;
}

interface ToastState {
  toasts: Toast[];
  show: (code: ApiErrorCode, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],

  show: (code, tone = TOAST_TONES.danger) => {
    const id = nextId++;
    set((state) => ({
      // Newest last, capped at three — a technician who loses connection mid-shift can otherwise
      // stack a dozen identical failures over the whole screen.
      toasts: [...state.toasts, { id, code, tone, durationMs: DEFAULT_DURATION_MS }].slice(-3),
    }));
  },

  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) })),
}));

/** Callable from outside React — the whole reason this store exists. See
 *  `lib/queryClient.ts`'s `MutationCache.onError`. */
export function showToast(code: ApiErrorCode, tone: ToastTone = TOAST_TONES.danger): void {
  useToasts.getState().show(code, tone);
}
