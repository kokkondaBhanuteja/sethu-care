import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AppBar } from "./AppBar";

describe("AppBar", () => {
  // The package contract forbids importing @sethu/i18n: a component that resolves its own copy
  // cannot be reviewed in Storybook in three locales, which is the whole reason the rule exists.
  it("labels the back button from the backLabel prop", () => {
    render(<AppBar title="Today" showBack backLabel="वापस" onBack={() => {}} />);
    expect(screen.getByRole("button", { name: "वापस" })).toBeInTheDocument();
  });

  it("calls onBack when the back button is pressed", async () => {
    const onBack = vi.fn();
    render(<AppBar title="Today" showBack backLabel="Back" onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("renders no back button on a root screen", () => {
    render(<AppBar title="Today" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
