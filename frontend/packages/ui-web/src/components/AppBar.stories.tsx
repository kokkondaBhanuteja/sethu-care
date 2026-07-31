import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bell } from "lucide-react";

import { AppBar } from "./AppBar";

// Text arrives entirely through props — this is the component the package's "no @sethu/i18n" rule
// exists for. Every story sets `backLabel` explicitly, the way a consuming app would from its own
// translation call, rather than the component resolving a copy of its own.
const meta = {
  title: "Shell/AppBar",
  component: AppBar,
  tags: ["autodocs"],
  parameters: { layout: "centered" },
  args: { title: "Home" },
} satisfies Meta<typeof AppBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A tab root: nothing to go back to, so no back affordance. */
export const Root: Story = {};

/** A screen reached by navigating forward: back is offered, labelled by whatever the app passes in. */
export const WithBack: Story = {
  args: { title: "Confirm booking", showBack: true, backLabel: "Back", onBack: () => {} },
};

/** The same screen with a Hindi label — proving the label is a prop, not a lookup this package owns. */
export const BackLabelHindi: Story = {
  args: { title: "आज", showBack: true, backLabel: "वापस", onBack: () => {} },
};

/** A trailing slot — a help link, a step count, an availability switch. */
export const WithActions: Story = {
  args: {
    title: "Notifications",
    actions: (
      <button
        type="button"
        aria-label="Notifications"
        className="flex size-9 items-center justify-center rounded-full text-ink hover:bg-inset"
      >
        <Bell className="size-5" aria-hidden="true" />
      </button>
    ),
  },
};

/** Truncates rather than wrapping: a two-line bar would shift every screen below it by 20px. */
export const LongTitle: Story = {
  args: {
    title: "Split AC deep clean and gas top-up service",
    showBack: true,
    backLabel: "Back",
    onBack: () => {},
  },
};
