import { create } from "zustand";
import type { ApiErrorCode } from "@sethu/api-client";

// Transient UI state, so zustand rather than TanStack Query.
//
// WHY A MODULE-LEVEL STORE AND NOT ui-web's useToast: the query client is built in main.tsx, at module
// scope, outside React. Its onMutationError cannot call a hook. A store can be written to from anywhere
// and read by a component inside the tree, which is the only shape that bridges the two.
//
// WHY NOT REUSE apps/admin's: that one carries undo windows, an action button and a draining progress
// bar, because the ops risk register gives cancel, suspend and block a 10-second undo. A customer app
// has no equivalent — nothing here is undoable — so importing it would mean inheriting three fields
// every caller ignores. (Apps cannot import apps anyway; promoting it would mean generalising ops
// machinery into a package for a consumer that needs none of it.)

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
   * storing whatever normalizeError produced — which is the server's English statusText when there is
   * one, and this app ships in three languages.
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
      // Newest last, and capped at three. A customer who loses connection mid-flow can otherwise stack
      // a dozen identical failures over the whole screen.
      toasts: [...state.toasts, { id, code, tone, durationMs: DEFAULT_DURATION_MS }].slice(-3),
    }));
  },

  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) })),
}));

/** Callable from outside React — the whole reason this store exists. */
export function showToast(code: ApiErrorCode, tone: ToastTone = TOAST_TONES.danger): void {
  useToasts.getState().show(code, tone);
}
