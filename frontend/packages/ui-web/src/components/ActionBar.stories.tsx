import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "./Button";
import { ActionBar } from "./ActionBar";

const meta = {
  title: "Shell/ActionBar",
  component: ActionBar,
  tags: ["autodocs"],
  parameters: { layout: "centered" },
} satisfies Meta<typeof ActionBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The default ("web") treatment: the neutral bar Storybook and the E2E harness assert against. */
export const Default: Story = {
  args: {
    caption: "Total ₹599",
    children: <Button className="h-12 w-full">Confirm booking</Button>,
  },
};

export const WithoutCaption: Story = {
  args: { children: <Button className="h-12 w-full">Use this address</Button> },
};

/** iOS: a translucent, blurred surface so content scrolling under it reads as depth, not a gap. */
export const IOS: Story = {
  args: {
    platform: "ios",
    caption: "Total ₹599",
    children: <Button className="h-12 w-full">Confirm booking</Button>,
  },
};

/**
 * Android: edge-to-edge, with extra clearance beyond `--safe-bottom` so the bar clears the gesture
 * strip — the same gap commit 79ab116 fixed for the admin console's native tab bar, made shell
 * behaviour here instead of staying app-local.
 */
export const Android: Story = {
  args: {
    platform: "android",
    caption: "Total ₹599",
    children: <Button className="h-12 w-full">Confirm booking</Button>,
  },
};
