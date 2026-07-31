import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MobileShell } from "./MobileShell";

describe("MobileShell", () => {
  it("renders the tab bar passed as a slot", () => {
    render(
      <MobileShell tabBar={<nav aria-label="Main">tabs</nav>}>
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.getByLabelText("Main")).toBeInTheDocument();
  });

  // The rule that stops a customer wandering out of a half-finished booking, and stops two bars
  // stacking over the home indicator. It is enforced by construction, not by convention.
  it("suppresses the tab bar whenever an action bar is present", () => {
    render(
      <MobileShell tabBar={<nav aria-label="Main">tabs</nav>} actionBar={<button>Confirm</button>}>
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.queryByLabelText("Main")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  it("renders no navigation region when no tab bar is given", () => {
    render(
      <MobileShell>
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  // Pins the platform-adaptive bottom chrome (Step 8b): Android WebViews can under-report the
  // safe-area inset for the gesture-navigation strip (commit 79ab116 hit this in the admin console),
  // so the shell adds an extra buffer around the tab bar specifically for "android". Would fail if
  // that buffer were removed or applied regardless of platform.
  it("adds extra bottom clearance around the tab bar on Android only", () => {
    const { rerender } = render(
      <MobileShell tabBar={<nav aria-label="Main">tabs</nav>} platform="android">
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.getByLabelText("Main").parentElement).toHaveClass("pb-2");

    rerender(
      <MobileShell tabBar={<nav aria-label="Main">tabs</nav>} platform="ios">
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.getByLabelText("Main").parentElement).not.toHaveClass("pb-2");
  });

  // ActionBar (the shared component) already adds its own Android clearance to its own padding when
  // told to, so the wrapper must not double it — this pins that the two do not stack.
  it("does not add the tab-bar clearance around an action bar", () => {
    render(
      <MobileShell actionBar={<button>Confirm</button>} platform="android">
        <p>content</p>
      </MobileShell>,
    );
    expect(screen.getByRole("button", { name: "Confirm" }).parentElement).not.toHaveClass("pb-2");
  });
});
