import type { Meta, StoryObj } from "@storybook/react-vite";

import { PushOptInBanner } from "./PushOptInBanner";

// The soft nudge shown on the live-booking screen the first time a customer has never been asked
// about notifications. Unlike apps/provider's push-permission screen, there is no "denied" variant
// to review here — PushOptInPrompt simply stops rendering this component once denied, rather than
// showing a different state of it.
const meta = {
  title: "Push/PushOptInBanner",
  component: PushOptInBanner,
  parameters: { layout: "padded" },
  args: {
    title: "Get notified without watching this screen",
    body: "We'll let you know the moment your technician is assigned or on the way.",
    enableLabel: "Enable notifications",
    dismissLabel: "Not now",
    onEnable: () => {},
    onDismiss: () => {},
  },
} satisfies Meta<typeof PushOptInBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Telugu, via the toolbar's locale switch — placeholder English copy behind the `live` namespace's
 *  recorded Part 15 exception (see packages/i18n's CLAUDE.md), but the layout must still hold up
 *  with longer strings. */
export const LongCopy: Story = {
  args: {
    title: "Turn on notifications so you never have to keep this screen open",
    body: "We will send you a notification the moment a technician is assigned to your booking, and again once they are on the way to your address.",
  },
};
