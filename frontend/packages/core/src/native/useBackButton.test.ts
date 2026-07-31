import { describe, expect, it } from "vitest";

import { createBackHandlerStack } from "./useBackButton";

describe("createBackHandlerStack", () => {
  // Android's back button is the single most-noticed native behaviour. Unhandled, it exits the app
  // from any screen - so a technician mid-job taps back to close a sheet and loses the whole app.
  //
  // Would this fail if reverted? Yes — a FIFO stack (or a single "most recently mounted" pointer that
  // is not actually last-in-first-out) would run "screen" first and record ["screen"], not ["sheet"].
  it("routes back to the most recently registered handler", () => {
    const stack = createBackHandlerStack();
    const calls: string[] = [];
    stack.push(() => {
      calls.push("screen");
      return true;
    });
    stack.push(() => {
      calls.push("sheet");
      return true;
    });

    stack.handle();
    expect(calls).toEqual(["sheet"]);
  });

  // A handler that declines (returns false) passes the press down, so a screen can opt out without
  // knowing what is below it.
  //
  // Would this fail if reverted? Yes — a version that stops at the first handler regardless of its
  // return value (or that never inspects the return value at all) would call only "sheet" and
  // record ["sheet"], never reaching "screen".
  it("falls through to the next handler when one declines", () => {
    const stack = createBackHandlerStack();
    const calls: string[] = [];
    stack.push(() => {
      calls.push("screen");
      return true;
    });
    stack.push(() => {
      calls.push("sheet");
      return false;
    });

    stack.handle();
    expect(calls).toEqual(["sheet", "screen"]);
  });

  // Unregistering must not disturb handlers registered after it - unmount order is not registration
  // order in React.
  //
  // Would this fail if reverted? Yes — a `push` whose remover deletes by STACK POSITION (e.g. "pop
  // the Nth entry") rather than by the exact handler reference would remove "second" instead of
  // "first" here, since "first" is no longer at the position it was pushed at once order is
  // reasoned about positionally.
  it("removes a handler without shifting the others", () => {
    const stack = createBackHandlerStack();
    const calls: string[] = [];
    const remove = stack.push(() => {
      calls.push("first");
      return true;
    });
    stack.push(() => {
      calls.push("second");
      return true;
    });
    remove();

    stack.handle();
    expect(calls).toEqual(["second"]);
  });

  // With nothing registered the press is NOT swallowed, so the OS default (exit) still applies on
  // the root screen. Swallowing it there traps the user in the app.
  //
  // Would this fail if reverted? Yes — a `handle()` that defaults to `true` (or to whatever the last
  // handler in an empty array would coerce to) when the stack is empty would report the press as
  // handled, which is exactly the "back button no longer exits the app" regression this guards.
  it("reports unhandled when the stack is empty", () => {
    expect(createBackHandlerStack().handle()).toBe(false);
  });
});
