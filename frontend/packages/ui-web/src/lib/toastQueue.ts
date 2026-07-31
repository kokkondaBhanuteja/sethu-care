import { create } from "zustand";
import type { ReactNode } from "react";

import type { ToastTone } from "../components/Toast";

// The module-level, callable-outside-React counterpart to Toast.tsx's ToastProvider/useToast.
//
// WHY THIS EXISTS ALONGSIDE ToastProvider/useToast: apps/customer and apps/provider each build
// their TanStack Query client at module scope (in main.tsx) and wire a MutationCache.onError hook
// there. That hook cannot call a hook, so it cannot reach a value that only exists inside
// <ToastProvider>. A zustand store can be written to from anywhere and read by a component mounted
// inside the tree, which is the only shape that bridges the two — both apps carried an identical
// copy of exactly this store (and of Toaster.tsx) before this promotion (Task 17).
//
// Text arrives here ALREADY TRANSLATED: this package must never import @sethu/i18n (a component
// that resolves its own copy cannot be reviewed in Storybook across three locales), so `title` and
// `description` are ReactNode, supplied by the calling app.

/** Newest last, capped at three — an app that loses connection mid-flow can otherwise stack a
 *  dozen identical failures over the whole screen (mirrors both apps' original cap). */
const MAX_QUEUED_TOASTS = 3;

/** Long enough to read a sentence on a phone, short enough not to sit over the thing you tapped. */
const DEFAULT_TOAST_QUEUE_DURATION_MS = 5_000;

export interface QueuedToast {
  readonly id: number;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly tone: ToastTone;
  readonly durationMs: number;
}

export interface ToastQueueOptions {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Auto-dismiss delay; pass 0 to dismiss on the next tick (used by tests). */
  durationMs?: number;
}

interface ToastQueueState {
  toasts: QueuedToast[];
  show: (options: ToastQueueOptions) => number;
  dismiss: (id: number) => void;
}

let nextToastQueueId = 1;

export const useToastQueue = create<ToastQueueState>((set) => ({
  toasts: [],

  show: (options) => {
    const id = nextToastQueueId++;
    const queuedToast: QueuedToast = {
      id,
      title: options.title,
      tone: options.tone ?? "danger",
      durationMs: options.durationMs ?? DEFAULT_TOAST_QUEUE_DURATION_MS,
      ...(options.description === undefined ? {} : { description: options.description }),
    };
    set((state) => ({ toasts: [...state.toasts, queuedToast].slice(-MAX_QUEUED_TOASTS) }));
    return id;
  },

  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));

/** Callable from outside React — the whole reason this store exists (see file comment above). */
export function queueToast(options: ToastQueueOptions): number {
  return useToastQueue.getState().show(options);
}

/** Non-hook dismiss, for symmetry with `queueToast` — most callers dismiss via the rendered
 *  <Toaster>'s button instead, which already has the store's `dismiss` through the hook. */
export function dismissQueuedToast(id: number): void {
  useToastQueue.getState().dismiss(id);
}
