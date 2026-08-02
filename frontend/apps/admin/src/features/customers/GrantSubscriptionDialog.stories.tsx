import type { Meta, StoryObj } from "@storybook/react-vite";

import { GrantSubscriptionDialog } from "./GrantSubscriptionDialog";
import { SUBSCRIPTION_PLAN_FIXTURES } from "./subscription-plans.fixtures";

// The quiet subscription's grant instrument — one of the unverified surfaces this Storybook setup
// exists to finally review (see apps/admin/CLAUDE.md's Storybook section). No transport: the plan
// catalogue fixture is post-mapper data, same shape `useCustomerProfile` hands the real component.
const meta = {
  title: "Customers/GrantSubscriptionDialog",
  component: GrantSubscriptionDialog,
  parameters: { layout: "fullscreen" },
  args: {
    isOpen: true,
    isPending: false,
    plans: SUBSCRIPTION_PLAN_FIXTURES,
    onDismiss: () => {},
    onSubmit: async () => true,
  },
} satisfies Meta<typeof GrantSubscriptionDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The three curated tiers, none picked yet — Confirm stays disabled until one is. */
export const Default: Story = {};

/** The submit round trip in flight — Confirm shows its loading state and both buttons are inert. */
export const Pending: Story = {
  args: { isPending: true },
};

/** `GET /ops/subscription-plans` returned nothing — a catalogue-config gap, not a customer error.
 *  The picker still renders; there is simply nothing to choose. */
export const NoPlansAvailable: Story = {
  args: { plans: [] },
};
