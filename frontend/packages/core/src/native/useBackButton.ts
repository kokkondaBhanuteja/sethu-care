import { useEffect } from "react";
import { App } from "@capacitor/app";

import { currentPlatform } from "../platform";

/** A registered screen/sheet's answer to a back press: `true` if it consumed the press, `false` to
 *  let the next-oldest handler (or, with nothing left, the OS) have it. */
export type BackButtonHandler = () => boolean;

export interface BackHandlerStack {
  /** Registers a handler as the new top of the stack. Returns the function that removes it again. */
  push: (handler: BackButtonHandler) => () => void;
  /** Runs the topmost handler; if it declines, falls through to the next, and so on. Returns
   *  whether ANY handler consumed the press. */
  handle: () => boolean;
}

/**
 * A last-in-first-out stack of back-press handlers.
 *
 * WHY LIFO. This is the order a user perceives: a sheet opened over a screen must consume the press
 * before the screen under it does — that is the ENTIRE reason this is a stack and not, say, a single
 * "current screen" handler. React effects mount and unmount in whatever order components render and
 * unmount, which is not necessarily push order — `push`'s returned remover is keyed to the exact
 * handler it registered, not to stack position, so removing one never shifts the others.
 *
 * Pure and framework-free on purpose: this is the piece the brief calls out as directly testable
 * without a device, a plugin, or a rendered component — see `useBackButton.test.ts`.
 */
export function createBackHandlerStack(): BackHandlerStack {
  const handlers: BackButtonHandler[] = [];

  return {
    push(handler) {
      handlers.push(handler);
      return () => {
        const index = handlers.indexOf(handler);
        if (index !== -1) handlers.splice(index, 1);
      };
    },
    handle() {
      // Newest first. Each handler that declines (returns false) passes the press to the next-oldest
      // one, so a screen can opt out without knowing what, if anything, is registered below it.
      for (let index = handlers.length - 1; index >= 0; index -= 1) {
        // noUncheckedIndexedAccess makes this `| undefined` even though the loop bound guarantees a
        // value — `push`/the removal closure only ever grow or splice this array, never leave a gap.
        const handler = handlers[index];
        if (handler?.()) return true;
      }
      // Nothing registered, or everything declined: report unhandled so the caller lets the OS do
      // whatever it would have done with no listener at all (see registerAndroidBackButton below) —
      // swallowing the press here would trap a user on the root screen with no way out.
      return false;
    },
  };
}

// ONE stack for the whole app's lifetime. A screen/sheet calls useBackButton to join it; the native
// listener below (registered once, at boot) is the only thing that ever calls `handle()`.
const backHandlerStack = createBackHandlerStack();

/**
 * Registers `handler` as a back-press consumer for as long as the calling component is mounted.
 *
 * Call this from a screen or a sheet that should intercept the Android back button instead of
 * letting it fall through — e.g. a sheet closes itself and returns `true` while open, and returns
 * `false` while closed so a press still reaches whatever is underneath. See
 * `apps/provider/src/features/job/OtpSheet.tsx`.
 */
export function useBackButton(handler: BackButtonHandler): void {
  useEffect(() => backHandlerStack.push(handler), [handler]);
}

/**
 * Wires the stack to Android's real hardware/gesture back button. Call ONCE, at boot (a `main.tsx`,
 * alongside `stampPlatform()`) — never per-screen and never per-route.
 *
 * ANDROID ONLY. iOS has no hardware back button, so registering there would be dead code that reads
 * as support for something that cannot happen. Capacitor's own docs are the source for that: the
 * `backButton` event only ever fires on Android.
 *
 * Registering ANY listener for this event takes over ALL of the OS's default handling — with no
 * listener, Android exits the app (or, with WebView history, navigates it) unassisted; the moment one
 * is added, it becomes this code's job to decide, every time. That is why an unhandled press calls
 * `App.exitApp()` explicitly rather than doing nothing: doing nothing would strand the user on the
 * root screen with a back button that no longer works at all.
 */
export function registerAndroidBackButton(): void {
  if (currentPlatform() !== "android") return;

  void App.addListener("backButton", () => {
    const handled = backHandlerStack.handle();
    if (!handled) void App.exitApp();
  });
}
